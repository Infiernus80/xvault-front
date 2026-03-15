export interface UploadItem {
	id: string;
	file: File;
	progress: number;
	bytesUploaded: number;
	bytesTotal: number;
	status: 'idle' | 'uploading' | 'success' | 'error' | 'aborted';
	errorMessage?: string;
	uploadUrl?: string;
}
