import {
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  FileArchive,
  FileSpreadsheet,
  FileCode2,
  File,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export function FileCategoryIcon({
  category,
  extension,
  className = 'h-5 w-5',
}: {
  category: string;
  extension?: string;
  className?: string;
}) {
  const ext = (extension || '').toLowerCase();

  if (category === 'photo') return <ImageIcon className={cn(className, 'text-sky-500')} />;
  if (category === 'video') return <Film className={cn(className, 'text-violet-500')} />;
  if (category === 'audio') return <Music className={cn(className, 'text-pink-500')} />;

  if (ext === 'pdf') return <FileText className={cn(className, 'text-rose-500')} />;
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext))
    return <FileSpreadsheet className={cn(className, 'text-emerald-600')} />;
  if (['json', 'ts', 'tsx', 'js', 'py', 'md', 'html', 'css', 'xml', 'yml', 'yaml'].includes(ext))
    return <FileCode2 className={cn(className, 'text-amber-500')} />;
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext))
    return <FileArchive className={cn(className, 'text-orange-500')} />;
  if (category === 'document') return <FileText className={cn(className, 'text-blue-500')} />;

  return <File className={cn(className, 'text-slate-400')} />;
}
