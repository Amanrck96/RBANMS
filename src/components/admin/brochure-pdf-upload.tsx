'use client';

import { useState, useRef } from 'react';
import { auth } from '@/lib/firebase-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Loader2, Upload, FileText, CheckCircle2, ExternalLink, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface BrochurePdfUploadProps {
    currentLink: string;
    onLinkChange: (url: string) => void;
}

export function BrochurePdfUpload({ currentLink, onLinkChange }: BrochurePdfUploadProps) {
    const [uploading, setUploading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
    const [isDragOver, setIsDragOver] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { toast } = useToast();

    const handleFile = async (file: File) => {
        if (!file) return;

        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
            toast({ title: 'Invalid File', description: 'Please upload a PDF file.', variant: 'destructive' });
            return;
        }

        if (file.size > 50 * 1024 * 1024) {
            toast({ title: 'File Too Large', description: 'Maximum PDF size is 50MB.', variant: 'destructive' });
            return;
        }

        setUploading(true);
        setProgress(20);

        try {
            const token = await auth?.currentUser?.getIdToken();
            const formData = new FormData();
            formData.append('file', file);
            formData.append('folder', 'documents/brochures');

            setProgress(50);

            const res = await fetch('/api/upload-pdf', {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` },
                body: formData,
            });

            setProgress(85);

            if (!res.ok) {
                const errorData = await res.json().catch(() => ({}));
                throw new Error(errorData.error || `Upload failed with status: ${res.status}`);
            }

            const data = await res.json();
            setProgress(100);
            onLinkChange(data.url);
            setUploadedFileName(file.name);
            toast({ title: '✅ Brochure Uploaded!', description: `"${file.name}" is now live. Remember to Save Changes.` });
        } catch (error: any) {
            console.error('PDF Upload error:', error);
            toast({ title: 'Upload Failed', description: error.message || 'Could not upload PDF.', variant: 'destructive' });
        } finally {
            setUploading(false);
            setTimeout(() => setProgress(0), 2000);
        }
    };

    const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) handleFile(file);
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFile(file);
    };

    const isCloudinaryUrl = currentLink && currentLink.includes('cloudinary.com');
    const isDriveUrl = currentLink && currentLink.includes('drive.google.com');

    return (
        <div className="space-y-4">
            {/* Upload Drop Zone */}
            <div>
                <Label className="text-xs font-bold uppercase tracking-wider text-indigo-800 mb-2 block">
                    Upload New Brochure PDF
                </Label>
                <div
                    className={`relative border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all duration-200 ${
                        isDragOver
                            ? 'border-indigo-500 bg-indigo-100'
                            : uploading
                            ? 'border-indigo-300 bg-indigo-50'
                            : 'border-indigo-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/50'
                    }`}
                    onClick={() => !uploading && fileInputRef.current?.click()}
                    onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={handleDrop}
                >
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,application/pdf"
                        className="hidden"
                        onChange={handleInputChange}
                        disabled={uploading}
                    />
                    {uploading ? (
                        <div className="flex flex-col items-center gap-3">
                            <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
                            <p className="text-sm font-medium text-indigo-700">Uploading brochure...</p>
                            <Progress value={progress} className="w-full h-2 max-w-xs" />
                            <p className="text-xs text-indigo-500">{progress}%</p>
                        </div>
                    ) : uploadedFileName ? (
                        <div className="flex flex-col items-center gap-2">
                            <CheckCircle2 className="h-8 w-8 text-green-500" />
                            <p className="text-sm font-semibold text-green-700">Upload complete!</p>
                            <p className="text-xs text-slate-500 font-mono">{uploadedFileName}</p>
                            <p className="text-xs text-indigo-600 mt-1">Click or drag to replace</p>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-2">
                            <div className="p-3 rounded-full bg-indigo-100">
                                <Upload className="h-6 w-6 text-indigo-600" />
                            </div>
                            <p className="text-sm font-semibold text-slate-700">
                                Click to upload or drag & drop
                            </p>
                            <p className="text-xs text-slate-500">PDF files only · Max 50MB</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Current Link Status */}
            {currentLink && (
                <div className={`flex items-start gap-3 p-3 rounded-lg border ${
                    isCloudinaryUrl ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'
                }`}>
                    <FileText className={`h-4 w-4 mt-0.5 flex-shrink-0 ${isCloudinaryUrl ? 'text-green-600' : 'text-amber-600'}`} />
                    <div className="flex-1 min-w-0">
                        <p className={`text-xs font-bold uppercase tracking-wider ${isCloudinaryUrl ? 'text-green-700' : 'text-amber-700'}`}>
                            {isCloudinaryUrl ? '✅ Hosted on Cloudinary' : isDriveUrl ? '🔗 Google Drive Link' : '🔗 External Link'}
                        </p>
                        <p className="text-xs text-slate-600 truncate font-mono mt-0.5">{currentLink}</p>
                    </div>
                    <a
                        href={currentLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-shrink-0"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <ExternalLink className="h-3.5 w-3.5 text-slate-400 hover:text-slate-700 transition-colors" />
                    </a>
                </div>
            )}

            {/* Manual Override */}
            <div className="space-y-1.5">
                <Label className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                    Or enter link manually (Google Drive / URL)
                </Label>
                <div className="flex gap-2">
                    <Input
                        value={currentLink}
                        onChange={(e) => { onLinkChange(e.target.value); setUploadedFileName(null); }}
                        placeholder="https://drive.google.com/... or https://..."
                        className="bg-white text-sm"
                    />
                    {currentLink && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-slate-400 hover:text-red-500"
                            onClick={() => { onLinkChange(''); setUploadedFileName(null); }}
                        >
                            <X className="h-4 w-4" />
                        </Button>
                    )}
                </div>
            </div>
        </div>
    );
}
