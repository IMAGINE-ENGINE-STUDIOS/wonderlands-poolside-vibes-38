/**
 * CustomerFilesPanel — the customer's own gallery folder, embedded in
 * the customer dashboard (/account, "My files" chapter) so the customer
 * tracks their project and sees all their files in one place.
 *
 * Access follows the folder access rule (founder, 2026-11-14): a
 * customer opens ONLY their own folder, and only through its share
 * token. The token is resolved server side by the get_my_gallery_token
 * RPC, which matches the signed in customer's profile name against
 * root gallery folder names and returns a token only on a unique
 * match. Every folder and file read then goes through the token
 * scoped get_shared_gallery RPC, exactly as on the standalone shared
 * gallery page. This panel never lists folders, and no other
 * customer's folder can be reached from it.
 */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem,
  ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import {
  ExternalLink, File, FileText, Film, Image, Folder,
  ChevronRight, Download, Printer, Send, BookOpen, Copy, Check, Loader2,
} from 'lucide-react';
import { GalleryFile } from '@/hooks/useGallery';
import { downloadFile, printFile, forwardFile } from '@/components/gallery/galleryUtils';
import FileViewer from '@/components/gallery/FileViewer';
import GalleryFlipBook from '@/components/gallery/GalleryFlipBook';
import { resolveFolderContractLink } from '@/components/gallery/folderContract';
import { galleryThumbUrl } from '@/components/gallery/useThumbnail';
import { EmptyState, Skeleton } from '@/components/shell/EditorialShell';
import { useToast } from '@/hooks/use-toast';

interface SharedFolder {
  id: string;
  name: string;
  parent_folder_id: string | null;
}

type SharedFile = { id: string; file_name: string; file_url: string; file_type: string | null; file_size: number | null; created_at: string };

const getFileIcon = (type: string | null) => {
  if (!type) return <File className="h-8 w-8 text-muted-foreground" />;
  if (type.startsWith('image/')) return <Image className="h-8 w-8 text-blue-500" />;
  if (type.startsWith('video/')) return <Film className="h-8 w-8 text-purple-500" />;
  if (type === 'application/pdf') return <FileText className="h-8 w-8 text-red-500" />;
  return <File className="h-8 w-8 text-muted-foreground" />;
};

const formatSize = (bytes: number | null) => {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/** Map shared file data to GalleryFile shape for the FileViewer */
const toGalleryFile = (f: SharedFile, folderId: string): GalleryFile => ({
  id: f.id,
  folder_id: folderId,
  file_name: f.file_name,
  file_url: f.file_url,
  file_type: f.file_type,
  file_size: f.file_size,
  thumbnail_url: null,
  description: null,
  uploaded_by: null,
  created_at: f.created_at,
  sort_order: 0,
});

const CustomerFilesPanel = () => {
  const { toast } = useToast();
  const [token, setToken] = useState<string | null>(null);
  const [resolving, setResolving] = useState(true);
  const [noFolder, setNoFolder] = useState(false);
  const [rootFolder, setRootFolder] = useState<{ id: string; name: string } | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([]);
  const [subfolders, setSubfolders] = useState<SharedFolder[]>([]);
  const [files, setFiles] = useState<SharedFile[]>([]);
  const [loading, setLoading] = useState(false);

  // FileViewer state
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);

  // Flip book + contract link for this customer's folder
  const [flipOpen, setFlipOpen] = useState(false);
  const [flipStartFileId, setFlipStartFileId] = useState<string | undefined>(undefined);
  const [contractBusy, setContractBusy] = useState(false);
  const [contractCopied, setContractCopied] = useState(false);

  // Resolve this customer's own folder token, server side.
  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await supabase.rpc('get_my_gallery_token' as any);
      if (!alive) return;
      if (typeof data === 'string' && data) setToken(data);
      else setNoFolder(true);
      setResolving(false);
    })();
    return () => { alive = false; };
  }, []);

  // Load the root folder for the resolved token.
  useEffect(() => {
    if (!token) return;
    let alive = true;
    (async () => {
      const { data } = await supabase.rpc('get_shared_gallery' as any, { _token: token });
      if (!alive) return;
      const folder = (data as any)?.root;
      if (!folder) { setNoFolder(true); return; }
      setRootFolder(folder);
      setCurrentFolderId(folder.id);
      setBreadcrumbs([{ id: folder.id, name: folder.name }]);
    })();
    return () => { alive = false; };
  }, [token]);

  const loadFolderContents = useCallback(async (folderId: string) => {
    if (!token) return;
    setLoading(true);
    const { data } = await supabase.rpc('get_shared_gallery' as any, { _token: token, _folder_id: folderId });
    setSubfolders(((data as any)?.folders) || []);
    setFiles(((data as any)?.files) || []);
    setLoading(false);
  }, [token]);

  useEffect(() => {
    if (currentFolderId) loadFolderContents(currentFolderId);
  }, [currentFolderId, loadFolderContents]);

  const navigateToSubfolder = (folder: SharedFolder) => {
    setCurrentFolderId(folder.id);
    setBreadcrumbs(prev => [...prev, { id: folder.id, name: folder.name }]);
  };

  const navigateToBreadcrumb = (index: number) => {
    const target = breadcrumbs[index];
    setCurrentFolderId(target.id);
    setBreadcrumbs(prev => prev.slice(0, index + 1));
  };

  const openFileViewer = (fileIndex: number) => {
    setViewerIndex(fileIndex);
    setViewerOpen(true);
  };

  const openContract = async () => {
    if (!rootFolder) return;
    const tab = window.open('', '_blank');
    setContractBusy(true);
    try {
      const link = await resolveFolderContractLink(rootFolder.id, rootFolder.name);
      if (tab) tab.location.href = link;
      else {
        await navigator.clipboard.writeText(link).catch(() => {});
        toast({ title: 'Contract link copied', description: 'Pop-ups were blocked, so the link was copied instead.' });
      }
    } catch {
      if (tab) tab.close();
      toast({ title: 'Contract unavailable', description: 'Please try again in a moment.', variant: 'destructive' });
    } finally {
      setContractBusy(false);
    }
  };

  const copyContractLink = async () => {
    if (!rootFolder) return;
    setContractBusy(true);
    try {
      const link = await resolveFolderContractLink(rootFolder.id, rootFolder.name);
      await navigator.clipboard.writeText(link);
      setContractCopied(true);
      toast({ title: 'Contract link copied!' });
      setTimeout(() => setContractCopied(false), 2000);
    } catch {
      toast({ title: 'Contract unavailable', description: 'Please try again in a moment.', variant: 'destructive' });
    } finally {
      setContractBusy(false);
    }
  };

  if (resolving || (token && !rootFolder && !noFolder)) {
    return <div className="grid gap-4 sm:grid-cols-3"><Skeleton /><Skeleton /><Skeleton /></div>;
  }

  if (noFolder) {
    return (
      <EmptyState
        title="No files yet"
        body="Documents and images for your project will appear here as your project moves forward."
      />
    );
  }

  const currentName = breadcrumbs[breadcrumbs.length - 1]?.name || '';
  const totalItems = subfolders.length + files.length;
  const galleryFiles: GalleryFile[] = currentFolderId
    ? files.map(f => toGalleryFile(f, currentFolderId))
    : [];

  return (
    <div>
      <div className="mb-6">
        {breadcrumbs.length > 1 && (
          <nav className="flex items-center gap-1 text-sm mb-2 flex-wrap">
            {breadcrumbs.map((crumb, i) => (
              <span key={crumb.id} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                {i < breadcrumbs.length - 1 ? (
                  <button onClick={() => navigateToBreadcrumb(i)} className="text-primary hover:underline">
                    {crumb.name}
                  </button>
                ) : (
                  <span className="text-foreground font-medium">{crumb.name}</span>
                )}
              </span>
            ))}
          </nav>
        )}

        <p className="text-sm text-muted-foreground">
          {subfolders.length > 0 && `${subfolders.length} folder${subfolders.length !== 1 ? 's' : ''}`}
          {subfolders.length > 0 && files.length > 0 && ', '}
          {files.length > 0 && `${files.length} file${files.length !== 1 ? 's' : ''}`}
          {totalItems === 0 && 'This folder is empty for now.'}
        </p>

        <div className="flex items-center gap-2 mt-4 flex-wrap">
          <div className="flex items-center">
            <Button variant="outline" size="sm" className="rounded-none border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={openContract} disabled={contractBusy}>
              {contractBusy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <FileText className="h-4 w-4 mr-1" />} Contract
            </Button>
            <Button variant="outline" size="sm" className="rounded-none border-l-0 border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white h-10 w-10 px-0" onClick={copyContractLink} disabled={contractBusy} title="Copy your contract link" aria-label="Copy your contract link">
              {contractCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </Button>
          </div>
          {files.some(f => f.file_type?.startsWith('image/')) && (
            <Button variant="outline" size="sm" className="rounded-none border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={() => { setFlipStartFileId(undefined); setFlipOpen(true); }}>
              <BookOpen className="h-4 w-4 mr-1" /> Flip Book
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex justify-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      ) : totalItems === 0 ? (
        <EmptyState
          title="This folder is empty"
          body="Documents and images for your project will appear here as your project moves forward."
        />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {subfolders.map(folder => (
            <Card
              key={folder.id}
              className="group cursor-pointer hover:shadow-md transition-shadow border-border"
              onClick={() => navigateToSubfolder(folder)}
            >
              <div className="aspect-square bg-muted flex items-center justify-center">
                <Folder className="h-16 w-16 text-primary/60" />
              </div>
              <CardContent className="p-3">
                <p className="text-xs font-medium text-foreground truncate">{folder.name}</p>
                <p className="text-[10px] text-muted-foreground">Folder</p>
              </CardContent>
            </Card>
          ))}

          {files.map((file, fileIndex) => (
            <ContextMenu key={file.id}>
              <ContextMenuTrigger>
                <Card
                  className="group overflow-hidden border-border cursor-pointer hover:shadow-md transition-shadow"
                  onClick={() => openFileViewer(fileIndex)}
                >
                  <div className="aspect-square bg-muted flex items-center justify-center relative overflow-hidden">
                    {file.file_type?.startsWith('image/') ? (
                      <img src={galleryThumbUrl(file.file_url) ?? file.file_url} alt={file.file_name} className="w-full h-full object-cover" loading="lazy" decoding="async" />
                    ) : file.file_type?.startsWith('video/') ? (
                      <video src={file.file_url} className="w-full h-full object-cover" preload="none" />
                    ) : (
                      getFileIcon(file.file_type)
                    )}
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                      <div className="flex gap-1.5">
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8"
                          onClick={(e) => { e.stopPropagation(); openFileViewer(fileIndex); }}
                        >
                          <ExternalLink className="h-4 w-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8"
                          onClick={(e) => { e.stopPropagation(); downloadFile(file.file_url, file.file_name); }}
                        >
                          <Download className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </div>
                  <CardContent className="p-3">
                    <p className="text-xs font-medium text-foreground truncate">{file.file_name}</p>
                    <p className="text-[10px] text-muted-foreground">{formatSize(file.file_size)}</p>
                  </CardContent>
                </Card>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onClick={() => openFileViewer(fileIndex)}>
                  <ExternalLink className="h-4 w-4 mr-2" /> Open
                </ContextMenuItem>
                <ContextMenuItem onClick={() => downloadFile(file.file_url, file.file_name)}>
                  <Download className="h-4 w-4 mr-2" /> Download
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onClick={() => printFile(file.file_url)}>
                  <Printer className="h-4 w-4 mr-2" /> Print
                </ContextMenuItem>
                <ContextMenuItem onClick={() => forwardFile(file.file_url, file.file_name)}>
                  <Send className="h-4 w-4 mr-2" /> Forward via Email
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
        </div>
      )}

      {/* File Viewer, same UI as the shared gallery page */}
      <FileViewer
        files={galleryFiles}
        initialIndex={viewerIndex}
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        onFlipBook={(fileId) => { setFlipStartFileId(fileId); setViewerOpen(false); setFlipOpen(true); }}
      />

      {/* Flip Book view of this folder's images */}
      <GalleryFlipBook
        open={flipOpen}
        onOpenChange={setFlipOpen}
        folderName={currentName}
        files={galleryFiles}
        startFileId={flipStartFileId}
      />
    </div>
  );
};

export default CustomerFilesPanel;
