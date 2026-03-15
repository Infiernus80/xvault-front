'use client';

import { useCallback, useRef, useState } from 'react';
import * as tus from 'tus-js-client';
import { UploadItem } from '../types/upload';

interface StartUploadParams {
	file: File;
	metadata?: Record<string, string>;
}

interface UseTusUploadReturn {
	uploads: UploadItem[];
	startUpload: (params: StartUploadParams) => void;
	abortUpload: (id: string) => void;
	clearFinished: () => void;
}

type UploadMap = Record<string, tus.Upload>;

const createUploadId = (): string => {
	return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export const useTusUpload = (): UseTusUploadReturn => {
	const [uploads, setUploads] = useState<UploadItem[]>([]);
	const uploadsRef = useRef<UploadMap>({});

	const updateUpload = useCallback(
		(id: string, updater: (item: UploadItem) => UploadItem) => {
			setUploads(prev =>
				prev.map(item => (item.id === id ? updater(item) : item)),
			);
		},
		[],
	);

	const startUpload = useCallback(
		({ file, metadata = {} }: StartUploadParams) => {
			const endpoint = process.env.NEXT_PUBLIC_TUS_ENDPOINT;

			if (!endpoint) {
				throw new Error('Falta NEXT_PUBLIC_TUS_ENDPOINT en .env.local');
			}

			const id = createUploadId();

			const newItem: UploadItem = {
				id,
				file,
				progress: 0,
				bytesUploaded: 0,
				bytesTotal: file.size,
				status: 'idle',
			};

			setUploads(prev => [...prev, newItem]);

			const token = process.env.NEXT_PUBLIC_API_TOKEN;

			const upload = new tus.Upload(file, {
				endpoint,
				retryDelays: [0, 1000, 3000, 5000],
				metadata: {
					filename: file.name,
					filetype: file.type || 'application/octet-stream',
					...metadata,
				},
				headers: token
					? {
							Authorization: `Bearer ${token}`,
						}
					: {},
				removeFingerprintOnSuccess: true,
				onBeforeRequest: req => {
					console.log(
						'Iniciando request tus:',
						req.getMethod(),
						req.getURL(),
					);
				},
				onError: error => {
					console.error('Error en subida:', error);

					updateUpload(id, item => ({
						...item,
						status: 'error',
						errorMessage: error.message,
					}));
				},
				onProgress: (bytesUploaded, bytesTotal) => {
					const progress = Math.floor(
						(bytesUploaded / bytesTotal) * 100,
					);

					updateUpload(id, item => ({
						...item,
						progress,
						bytesUploaded,
						bytesTotal,
						status: 'uploading',
					}));
				},
				onSuccess: () => {
					updateUpload(id, item => ({
						...item,
						progress: 100,
						bytesUploaded: file.size,
						bytesTotal: file.size,
						status: 'success',
						uploadUrl: upload.url ?? undefined,
					}));
				},
			});

			uploadsRef.current[id] = upload;

			upload
				.findPreviousUploads()
				.then(previousUploads => {
					if (previousUploads.length > 0) {
						upload.resumeFromPreviousUpload(previousUploads[0]);
					}

					updateUpload(id, item => ({
						...item,
						status: 'uploading',
					}));

					upload.start();
				})
				.catch((error: unknown) => {
					console.error(
						'No se pudieron buscar subidas previas:',
						error,
					);
					upload.start();
				});
		},
		[updateUpload],
	);

	const abortUpload = useCallback(
		(id: string) => {
			const upload = uploadsRef.current[id];

			if (!upload) return;

			upload.abort();

			updateUpload(id, item => ({
				...item,
				status: 'aborted',
				errorMessage: 'Carga cancelada por el usuario',
			}));
		},
		[updateUpload],
	);

	const clearFinished = useCallback(() => {
		setUploads(prev =>
			prev.filter(
				item => item.status === 'uploading' || item.status === 'idle',
			),
		);
	}, []);

	return {
		uploads,
		startUpload,
		abortUpload,
		clearFinished,
	};
};
