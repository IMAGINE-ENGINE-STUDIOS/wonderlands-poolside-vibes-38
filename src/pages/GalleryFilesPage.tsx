import { useState, useRef, useCallback, useMemo, useEffect } from 'react';
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction,
} from '@/components/ui/alert-dialog';
import { useGallery, useGalleryFiles, GalleryFolder } from '@/hooks/useGallery';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem,
  ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { useToast } from '@/hooks/use-toast';
import {
  FolderPlus, ArrowLeft, Upload, Folder, Search,
  Link2, ExternalLink, Download, Trash2, Printer, CheckSquare, XSquare, BookOpen,
  FileText, Loader2, Copy, Check, FolderInput,
} from 'lucide-react';
import FileCard from '@/components/gallery/FileCard';
import GalleryFlipBook from '@/components/gallery/GalleryFlipBook';
import { resolveFolderContractLink } from '@/components/gallery/folderContract';
import FolderCard from '@/components/gallery/FolderCard';
import { downloadFile, downloadFilesAsZip } from '@/components/gallery/galleryUtils';
import FileViewer from '@/components/gallery/FileViewer';
import UploadQueue, { UploadQueueItem } from '@/components/gallery/UploadQueue';

const GalleryFilesPage = () => {
  const { folders, loading, createFolder, deleteFolder, renameFolder, moveFolder, refetch: refetchFolders } = useGallery();
  // Navigation is a path: [gallery, sub-folder, ...]. selectedFolder is the
  // folder currently open (last entry); folderPath[0] is the root gallery,
  // which owns the contract link, the share token and the flip book.
  const [folderPath, setFolderPath] = useState<GalleryFolder[]>([]);
  const selectedFolder = folderPath.length ? folderPath[folderPath.length - 1].id : null;
  const rootFolder = folderPath.length ? folderPath[0] : null;
  const selectedFolderData = rootFolder ? { name: rootFolder.name, share_token: rootFolder.share_token } : null;
  const { files, loading: filesLoading, uploadFile, replaceFile, checkDuplicate, deleteFile: rawDeleteFile, renameFile, moveFile, bulkDelete: rawBulkDelete, bulkMove: rawBulkMove, refetch: refetchFiles } = useGalleryFiles(selectedFolder);
  const deleteFile = async (id: string) => { await rawDeleteFile(id); refetchFolders(); };
  const wrappedBulkDelete = async (ids: string[]) => { await rawBulkDelete(ids); refetchFolders(); };
  const wrappedBulkMove = async (ids: string[], targetFolderId: string) => { await rawBulkMove(ids, targetFolderId); refetchFolders(); };
  const wrappedMoveFile = async (id: string, targetFolderId: string) => { await moveFile(id, targetFolderId); refetchFolders(); };
  const [duplicateQueue, setDuplicateQueue] = useState<{ file: File; existingId: string; queueItemId: string } | null>(null);
  const [skipAll, setSkipAll] = useState(false);
  const [replaceAll, setReplaceAll] = useState(false);
  const consecutiveReplacesRef = useRef(0);
  const pendingUploadsRef = useRef<{ items: UploadQueueItem[]; index: number } | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [newFolderDesc, setNewFolderDesc] = useState('');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [flipOpen, setFlipOpen] = useState(false);
  const [flipStartFileId, setFlipStartFileId] = useState<string | undefined>(undefined);

  const openFlipBook = (fileId?: string) => {
    setFlipStartFileId(fileId);
    setViewerOpen(false);
    setFlipOpen(true);
  };

  // ---- Customer contract link (contract.html?c=<id>) ----
  const [contractLink, setContractLink] = useState<string | null>(null);
  const [contractBusy, setContractBusy] = useState(false);
  const [contractCopied, setContractCopied] = useState(false);

  useEffect(() => {
    setContractLink(null);
    setContractCopied(false);
  }, [rootFolder?.id]);

  const ensureContractLink = async (): Promise<string | null> => {
    if (contractLink) return contractLink;
    if (!rootFolder || !selectedFolderData) return null;
    setContractBusy(true);
    try {
      const link = await resolveFolderContractLink(rootFolder.id, selectedFolderData.name);
      setContractLink(link);
      return link;
    } catch {
      toast({
        title: 'Contract link unavailable',
        description: 'The contract record could not be reached. Please try again.',
        variant: 'destructive',
      });
      return null;
    } finally {
      setContractBusy(false);
    }
  };

  const openContract = async () => {
    if (contractLink) {
      window.open(contractLink, '_blank');
      return;
    }
    // Open the tab synchronously so the browser does not block it while
    // the link is being resolved/created.
    const tab = window.open('', '_blank');
    const link = await ensureContractLink();
    if (link && tab) tab.location.href = link;
    else if (tab) tab.close();
    else if (link) {
      await navigator.clipboard.writeText(link).catch(() => {});
      toast({ title: 'Contract link copied', description: 'Pop-ups were blocked, so the link was copied instead.' });
    }
  };

  const copyContractLink = async () => {
    const link = await ensureContractLink();
    if (!link) return;
    await navigator.clipboard.writeText(link);
    setContractCopied(true);
    toast({ title: 'Contract link copied!', description: `${selectedFolderData?.name ?? 'Customer'} — send it to the customer to open and sign.` });
    setTimeout(() => setContractCopied(false), 2000);
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();
  const [uploadQueue, setUploadQueue] = useState<UploadQueueItem[]>([]);
  const queueIdRef = useRef(0);

  const handleCreateFolder = async (parentId?: string) => {
    if (!newFolderName.trim()) return;
    await createFolder(newFolderName.trim(), newFolderDesc.trim(), parentId || undefined);
    setNewFolderName('');
    setNewFolderDesc('');
    setCreateDialogOpen(false);
  };

  const processUploadQueue = useCallback(async (queueItems: UploadQueueItem[]) => {
    for (let i = 0; i < queueItems.length; i++) {
      const item = queueItems[i];
      
      // Check for duplicate
      const existing = await checkDuplicate(item.file.name);
      if (existing) {
        // If skipAll is active, skip automatically
        if (skipAll) {
          setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'error', error: 'Skipped (duplicate)' } : q));
          continue;
        }
        // If replaceAll is active, replace automatically
        if (replaceAll) {
          setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'uploading', progress: 30 } : q));
          try {
            await replaceFile(existing.id, item.file);
            setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'done', progress: 100 } : q));
          } catch (err: any) {
            setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'error', error: err?.message || 'Replace failed' } : q));
          }
          continue;
        }
        // Pause and ask user
        pendingUploadsRef.current = { items: queueItems, index: i + 1 };
        setDuplicateQueue({ file: item.file, existingId: existing.id, queueItemId: item.id });
        return; // Will resume after user decision
      }

      setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'uploading', progress: 30 } : q));
      try {
        await uploadFile(item.file);
        setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'done', progress: 100 } : q));
      } catch (err: any) {
        setUploadQueue(prev => prev.map(q => q.id === item.id ? { ...q, status: 'error', error: err?.message || 'Upload failed' } : q));
      }
    }
    setUploading(false);
    refetchFolders();
  }, [checkDuplicate, uploadFile, replaceFile, refetchFolders, skipAll, replaceAll]);

  const handleDuplicateReplace = async () => {
    if (!duplicateQueue) return;
    const { file, existingId, queueItemId } = duplicateQueue;
    setDuplicateQueue(null);
    consecutiveReplacesRef.current += 1;
    
    setUploadQueue(prev => prev.map(q => q.id === queueItemId ? { ...q, status: 'uploading', progress: 30 } : q));
    try {
      await replaceFile(existingId, file);
      setUploadQueue(prev => prev.map(q => q.id === queueItemId ? { ...q, status: 'done', progress: 100 } : q));
    } catch (err: any) {
      setUploadQueue(prev => prev.map(q => q.id === queueItemId ? { ...q, status: 'error', error: err?.message || 'Replace failed' } : q));
    }
    
    // Continue with remaining items
    if (pendingUploadsRef.current) {
      const { items, index } = pendingUploadsRef.current;
      pendingUploadsRef.current = null;
      await processUploadQueue(items.slice(index));
    } else {
      setUploading(false);
    }
  };

  const handleDuplicateReplaceAll = async () => {
    setReplaceAll(true);
    await handleDuplicateReplace();
  };

  const handleDuplicateSkip = async () => {
    if (!duplicateQueue) return;
    const { queueItemId } = duplicateQueue;
    setDuplicateQueue(null);
    consecutiveReplacesRef.current = 0;
    
    setUploadQueue(prev => prev.map(q => q.id === queueItemId ? { ...q, status: 'error', error: 'Skipped (duplicate)' } : q));
    
    // Continue with remaining items
    if (pendingUploadsRef.current) {
      const { items, index } = pendingUploadsRef.current;
      pendingUploadsRef.current = null;
      await processUploadQueue(items.slice(index));
    } else {
      setUploading(false);
    }
  };

  const handleDuplicateSkipAll = async () => {
    setSkipAll(true);
    await handleDuplicateSkip();
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    setUploading(true);
    setSkipAll(false);
    setReplaceAll(false);
    consecutiveReplacesRef.current = 0;
    
    const queueItems: UploadQueueItem[] = Array.from(fileList).map(file => ({
      id: `upload-${++queueIdRef.current}`,
      file,
      status: 'queued' as const,
      progress: 0,
    }));
    setUploadQueue(prev => [...prev, ...queueItems]);
    await processUploadQueue(queueItems);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const copyShareLink = (token: string) => {
    const url = `${window.location.origin}/gallery/${token}`;
    navigator.clipboard.writeText(url);
    toast({ title: 'Link copied!', description: 'Private share link copied to clipboard' });
  };

  const openFolder = (folder: GalleryFolder) => {
    setFolderPath(prev => [...prev, folder]);
    setSelectedFiles(new Set());
    setSearchQuery('');
  };

  const goBack = () => {
    setFolderPath(prev => prev.slice(0, -1));
    setSelectedFiles(new Set());
    setSearchQuery('');
  };

  const handleFileSelect = (fileId: string, multi: boolean) => {
    setSelectedFiles(prev => {
      const next = new Set(multi ? prev : []);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const selectAll = () => {
    setSelectedFiles(new Set(filteredFiles.map(f => f.id)));
  };

  const clearSelection = () => setSelectedFiles(new Set());

  const handleBulkDelete = async () => {
    if (selectedFiles.size === 0) return;
    await wrappedBulkDelete(Array.from(selectedFiles));
    setSelectedFiles(new Set());
  };

  const handleBulkDownload = () => {
    const selected = files.filter(f => selectedFiles.has(f.id));
    if (selected.length === 0) return;
    downloadFilesAsZip(selected);
  };

  const handleBulkPrint = () => {
    const selected = files.filter(f => selectedFiles.has(f.id));
    selected.forEach(f => {
      if (f.file_type?.startsWith('image/') || f.file_type === 'application/pdf') {
        window.open(f.file_url, '_blank');
      }
    });
  };

  // ---- Move files between the gallery's main area and its sub-folders ----
  // A move only re-points gallery_files.folder_id; the stored file, its
  // bytes and its URL are never touched.
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [moveFileIds, setMoveFileIds] = useState<string[]>([]);

  const moveTargets = useMemo(() => {
    if (!rootFolder || !selectedFolder) return [];
    const targets: { id: string; label: string }[] = [];
    if (selectedFolder !== rootFolder.id) {
      targets.push({ id: rootFolder.id, label: `${rootFolder.name} — main area` });
    }
    folders
      .filter(f => f.parent_folder_id === rootFolder.id && f.id !== selectedFolder)
      .forEach(f => targets.push({ id: f.id, label: f.name }));
    return targets;
  }, [folders, rootFolder, selectedFolder]);

  const openMoveDialog = (fileIds: string[]) => {
    if (fileIds.length === 0 || moveTargets.length === 0) return;
    setMoveFileIds(fileIds);
    setMoveDialogOpen(true);
  };

  const handleMoveTo = async (targetFolderId: string) => {
    setMoveDialogOpen(false);
    if (moveFileIds.length === 1) {
      await wrappedMoveFile(moveFileIds[0], targetFolderId);
    } else if (moveFileIds.length > 1) {
      await wrappedBulkMove(moveFileIds, targetFolderId);
    }
    setMoveFileIds([]);
    setSelectedFiles(new Set());
  };

  // Drag & drop handlers
  const handleFileDragStart = (e: React.DragEvent, fileId: string) => {
    e.dataTransfer.setData('fileId', fileId);
    e.dataTransfer.setData('type', 'file');
  };

  const handleFolderDragStart = (e: React.DragEvent, folderId: string) => {
    e.dataTransfer.setData('folderId', folderId);
    e.dataTransfer.setData('type', 'folder');
  };

  const handleFolderDrop = (e: React.DragEvent, targetFolderId: string) => {
    e.preventDefault();
    const type = e.dataTransfer.getData('type');
    if (type === 'file') {
      const fileId = e.dataTransfer.getData('fileId');
      if (fileId) wrappedMoveFile(fileId, targetFolderId);
    } else if (type === 'folder') {
      const folderId = e.dataTransfer.getData('folderId');
      if (folderId && folderId !== targetFolderId) moveFolder(folderId, targetFolderId);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  // Drop files from OS onto the page
  const handlePageDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    if (!selectedFolder) return;
    const droppedFiles = e.dataTransfer.files;
    if (!droppedFiles.length) return;
    setUploading(true);
    setSkipAll(false);
    setReplaceAll(false);
    consecutiveReplacesRef.current = 0;

    const queueItems: UploadQueueItem[] = Array.from(droppedFiles).map(file => ({
      id: `upload-${++queueIdRef.current}`,
      file,
      status: 'queued' as const,
      progress: 0,
    }));
    setUploadQueue(prev => [...prev, ...queueItems]);
    await processUploadQueue(queueItems);
  }, [selectedFolder, processUploadQueue]);


  const currentFolders = folders.filter(f =>
    selectedFolder ? f.parent_folder_id === selectedFolder : !f.parent_folder_id
  );

  const filteredFolders = currentFolders.filter(f =>
    f.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredFiles = files.filter(f =>
    f.file_name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const hasSelection = selectedFiles.size > 0;

  return (
    <div
      className="min-h-screen bg-white"
      onDrop={handlePageDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      {/* Header — main-page editorial style: white, serif display title, hairline rule */}
      <div className="bg-white border-b border-zinc-200 px-4 py-6 sm:py-8">
        <div className="max-w-7xl mx-auto flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {selectedFolder && (
              <Button variant="ghost" size="icon" className="shrink-0 text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100" onClick={goBack}>
                <ArrowLeft className="h-5 w-5" />
              </Button>
            )}
            <div className="flex items-center gap-4 min-w-0">
              {/* Logo moved to /public/logo to keep brand assets separate from general imagery. */}
              <img loading="lazy" decoding="async" src="/logo/wonderlands-logo.webp" alt="Wonderlands" className="h-11 w-11 shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.3em] text-zinc-500">
                  {selectedFolder ? (folderPath.length > 1 ? rootFolder?.name : 'Gallery') : 'Wonderlands — Client Files'}
                </p>
                <h1 className="font-serif text-3xl sm:text-4xl font-light tracking-tight text-zinc-950 mt-1 break-words">
                  {selectedFolder ? folderPath[folderPath.length - 1].name : 'File Gallery'}
                </h1>
                <p className="text-zinc-500 text-sm mt-1">
                  {selectedFolder ? 'Manage files in this gallery' : 'Renders, manuals & documents repository'}
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedFolder && selectedFolderData && (
              <>
                <div className="flex items-center">
                  <Button variant="outline" size="sm" className="rounded-none border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={openContract} disabled={contractBusy}>
                    {contractBusy ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <FileText className="h-4 w-4 mr-1" />} Contract
                  </Button>
                  <Button variant="outline" size="sm" className="rounded-none border-l-0 border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white h-10 w-10 px-0" onClick={copyContractLink} disabled={contractBusy} title="Copy the customer's contract link" aria-label="Copy the customer's contract link">
                    {contractCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
                {files.some(f => f.file_type?.startsWith('image/')) && (
                  <Button variant="outline" size="sm" className="rounded-none border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={() => openFlipBook()}>
                    <BookOpen className="h-4 w-4 mr-1" /> Flip Book
                  </Button>
                )}
                <Button variant="outline" size="sm" className="rounded-none border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={() => copyShareLink(selectedFolderData.share_token)}>
                  <Link2 className="h-4 w-4 mr-1" /> Copy Link
                </Button>
                <Button size="sm" className="rounded-none bg-zinc-950 text-white hover:bg-zinc-800 border border-zinc-950 uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                  <Upload className="h-4 w-4 mr-1" /> {uploading ? 'Uploading...' : 'Upload Files'}
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={handleUpload}
                  accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.pptx"
                />
              </>
            )}
            {!selectedFolder && (
              <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
                <DialogTrigger asChild>
                  <Button size="sm" className="rounded-none bg-zinc-950 text-white hover:bg-zinc-800 border border-zinc-950 uppercase tracking-[0.18em] text-[11px] h-10 px-4">
                    <FolderPlus className="h-4 w-4 mr-1" /> New Gallery
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Create New Gallery</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4 mt-2">
                    <div>
                      <Label>Gallery Name</Label>
                      <Input value={newFolderName} onChange={e => setNewFolderName(e.target.value)} placeholder="e.g. Client Renders - Smith" />
                    </div>
                    <div>
                      <Label>Description (optional)</Label>
                      <Textarea value={newFolderDesc} onChange={e => setNewFolderDesc(e.target.value)} placeholder="What's in this gallery?" />
                    </div>
                    <Button onClick={() => handleCreateFolder()} className="w-full rounded-none bg-zinc-950 hover:bg-zinc-800 text-white uppercase tracking-[0.18em] text-[11px] h-10" disabled={!newFolderName.trim()}>
                      Create Gallery
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-10">
        {/* Bulk actions bar */}
        {hasSelection && (
          <div className="flex flex-wrap items-center gap-2 mb-6 p-3 bg-white border border-zinc-300">
            <span className="text-[11px] uppercase tracking-[0.18em] text-zinc-700 mr-2">{selectedFiles.size} selected</span>
            <Button variant="outline" size="sm" className="rounded-none uppercase tracking-[0.15em] text-[11px]" onClick={selectAll}>
              <CheckSquare className="h-4 w-4 mr-1" /> Select All
            </Button>
            <Button variant="outline" size="sm" className="rounded-none uppercase tracking-[0.15em] text-[11px]" onClick={clearSelection}>
              <XSquare className="h-4 w-4 mr-1" /> Clear
            </Button>
            <div className="h-4 w-px bg-zinc-300 mx-1" />
            {moveTargets.length > 0 && (
              <Button variant="outline" size="sm" className="rounded-none uppercase tracking-[0.15em] text-[11px]" onClick={() => openMoveDialog(Array.from(selectedFiles))}>
                <FolderInput className="h-4 w-4 mr-1" /> Move to…
              </Button>
            )}
            <Button variant="outline" size="sm" className="rounded-none uppercase tracking-[0.15em] text-[11px]" onClick={handleBulkDownload}>
              <Download className="h-4 w-4 mr-1" /> Download
            </Button>
            <Button variant="outline" size="sm" className="rounded-none uppercase tracking-[0.15em] text-[11px]" onClick={handleBulkPrint}>
              <Printer className="h-4 w-4 mr-1" /> Print
            </Button>
            <Button variant="destructive" size="sm" className="rounded-none uppercase tracking-[0.15em] text-[11px]" onClick={handleBulkDelete}>
              <Trash2 className="h-4 w-4 mr-1" /> Delete
            </Button>
          </div>
        )}

        {/* Search — hairline underline bar, like the main page's collection search */}
        <div className="relative mb-10 max-w-md">
          <Search className="absolute left-1 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <Input
            placeholder={selectedFolder ? 'Search files...' : 'Search galleries...'}
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="pl-8 rounded-none border-0 border-b border-zinc-300 shadow-none focus-visible:ring-0 focus-visible:border-zinc-950 placeholder:uppercase placeholder:tracking-[0.2em] placeholder:text-[11px]"
          />
        </div>

        {/* In-gallery toolbar: create a sub-folder + show where you are.
            This is the touch-reachable entry point for folders inside a
            gallery (the header and right-click menu are not). */}
        {selectedFolder && (
          <div className="flex flex-wrap items-center gap-2 mb-8">
            <Button variant="outline" size="sm" className="rounded-none border-zinc-950 bg-white text-zinc-950 hover:bg-zinc-950 hover:text-white uppercase tracking-[0.18em] text-[11px] h-10 px-4" onClick={() => setCreateDialogOpen(true)}>
              <FolderPlus className="h-4 w-4 mr-1" /> New Folder
            </Button>
            {folderPath.length > 1 && (
              <span className="text-[11px] uppercase tracking-[0.18em] text-zinc-500 ml-1">
                {folderPath.map(f => f.name).join('  /  ')}
              </span>
            )}
          </div>
        )}

        {/* Right-click on background context menu */}
        <ContextMenu>
          <ContextMenuTrigger className="min-h-[400px] block">
            {/* Folders View */}
            {!selectedFolder && (
              loading ? (
                <div className="flex justify-center py-20">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
                </div>
              ) : filteredFolders.length === 0 ? (
                <div className="text-center py-20">
                  <Folder className="h-16 w-16 text-zinc-300 mx-auto mb-4" />
                  <h3 className="font-serif text-2xl font-light text-zinc-950 mb-1">No galleries yet</h3>
                  <p className="text-zinc-500 text-sm">Create your first gallery or right-click to create one</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {filteredFolders.map(folder => (
                    <FolderCard
                      key={folder.id}
                      folder={folder}
                      onOpen={openFolder}
                      onDelete={deleteFolder}
                      onRename={renameFolder}
                      onCopyLink={copyShareLink}
                      onDragStart={handleFolderDragStart}
                      onDrop={handleFolderDrop}
                      onDragOver={handleDragOver}
                    />
                  ))}
                </div>
              )
            )}

            {/* Files View */}
            {selectedFolder && (
              filesLoading ? (
                <div className="flex justify-center py-20">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
                </div>
              ) : (
                <>
                  {/* Sub-folders */}
                  {filteredFolders.length > 0 && (
                    <div className="mb-8">
                      <h3 className="text-[10px] uppercase tracking-[0.3em] text-zinc-500 mb-4">Sub-folders</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                        {filteredFolders.map(folder => (
                          <FolderCard
                            key={folder.id}
                            folder={folder}
                            onOpen={openFolder}
                            onDelete={deleteFolder}
                            onRename={renameFolder}
                            onCopyLink={copyShareLink}
                            onDragStart={handleFolderDragStart}
                            onDrop={handleFolderDrop}
                            onDragOver={handleDragOver}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Files */}
                  {filteredFiles.length === 0 && filteredFolders.length === 0 ? (
                    <div className="text-center py-20">
                      <Upload className="h-16 w-16 text-zinc-300 mx-auto mb-4" />
                      <h3 className="font-serif text-2xl font-light text-zinc-950 mb-1">No files yet</h3>
                      <p className="text-zinc-500 text-sm">Upload files or drag & drop them here</p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5">
                      {filteredFiles.map((file, index) => (
                        <FileCard
                          key={file.id}
                          file={file}
                          isSelected={selectedFiles.has(file.id)}
                          onSelect={handleFileSelect}
                          onDelete={deleteFile}
                          onRename={renameFile}
                          onMove={moveTargets.length > 0 ? (id) => openMoveDialog([id]) : undefined}
                          onDragStart={handleFileDragStart}
                          onOpen={() => { setViewerIndex(index); setViewerOpen(true); }}
                        />
                      ))}
                    </div>
                  )}
                </>
              )
            )}
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onClick={() => setCreateDialogOpen(true)}>
              <FolderPlus className="h-4 w-4 mr-2" /> New Folder
            </ContextMenuItem>
            {selectedFolder && (
              <ContextMenuItem onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-4 w-4 mr-2" /> Upload Files
              </ContextMenuItem>
            )}
            {hasSelection && (
              <>
                <ContextMenuSeparator />
                {moveTargets.length > 0 && (
                  <ContextMenuItem onClick={() => openMoveDialog(Array.from(selectedFiles))}>
                    <FolderInput className="h-4 w-4 mr-2" /> Move Selected to… ({selectedFiles.size})
                  </ContextMenuItem>
                )}
                <ContextMenuItem onClick={handleBulkDownload}>
                  <Download className="h-4 w-4 mr-2" /> Download Selected ({selectedFiles.size})
                </ContextMenuItem>
                <ContextMenuItem className="text-destructive" onClick={handleBulkDelete}>
                  <Trash2 className="h-4 w-4 mr-2" /> Delete Selected ({selectedFiles.size})
                </ContextMenuItem>
              </>
            )}
          </ContextMenuContent>
        </ContextMenu>
      </div>

      {/* Create folder dialog for context menu */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedFolder ? 'Create Sub-folder' : 'Create New Gallery'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <Label>Name</Label>
              <Input value={newFolderName} onChange={e => setNewFolderName(e.target.value)} placeholder="Folder name..." />
            </div>
            <div>
              <Label>Description (optional)</Label>
              <Textarea value={newFolderDesc} onChange={e => setNewFolderDesc(e.target.value)} placeholder="What's in this folder?" />
            </div>
            <Button onClick={() => handleCreateFolder(selectedFolder || undefined)} className="w-full" disabled={!newFolderName.trim()}>
              Create
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Move dialog — full-width tap targets, works at phone width */}
      <Dialog open={moveDialogOpen} onOpenChange={setMoveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move {moveFileIds.length} file{moveFileIds.length !== 1 ? 's' : ''} to…</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 mt-2">
            {moveTargets.map(target => (
              <Button
                key={target.id}
                variant="outline"
                className="w-full justify-start rounded-none h-11 text-sm"
                onClick={() => handleMoveTo(target.id)}
              >
                <Folder className="h-4 w-4 mr-2 shrink-0" /> {target.label}
              </Button>
            ))}
            <p className="text-xs text-zinc-500 pt-1">Moving only changes which folder a file sits in. The file itself is never copied or deleted.</p>
          </div>
        </DialogContent>
      </Dialog>

      {/* File Viewer */}
      <FileViewer
        files={filteredFiles}
        initialIndex={viewerIndex}
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        onFilesChanged={refetchFiles}
        onFlipBook={(fileId) => openFlipBook(fileId)}
      />

      {/* Flip Book V3 view of the open folder's images */}
      {selectedFolder && (
        <GalleryFlipBook
          open={flipOpen}
          onOpenChange={setFlipOpen}
          folderName={selectedFolderData?.name ?? 'Gallery'}
          files={filteredFiles}
          startFileId={flipStartFileId}
        />
      )}

      {/* Upload Queue */}
      <UploadQueue
        items={uploadQueue}
        onDismiss={(id) => setUploadQueue(prev => prev.filter(q => q.id !== id))}
        onClearCompleted={() => setUploadQueue(prev => prev.filter(q => q.status !== 'done'))}
      />

      {/* Duplicate file dialog */}
      <AlertDialog open={!!duplicateQueue} onOpenChange={(open) => { if (!open) handleDuplicateSkip(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>File already exists</AlertDialogTitle>
            <AlertDialogDescription>
              A file named <span className="font-semibold text-foreground">"{duplicateQueue?.file.name}"</span> already exists in this folder. Would you like to replace it or skip this file?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap gap-2">
            <AlertDialogCancel onClick={handleDuplicateSkip}>Skip</AlertDialogCancel>
            <Button variant="outline" onClick={handleDuplicateSkipAll} className="border-muted-foreground/30">Skip All</Button>
            <AlertDialogAction onClick={handleDuplicateReplace}>Replace</AlertDialogAction>
            {consecutiveReplacesRef.current >= 3 && (
              <Button onClick={handleDuplicateReplaceAll} className="bg-[hsl(var(--coral))] hover:bg-[hsl(12,76%,55%)] text-white">Replace All</Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default GalleryFilesPage;
