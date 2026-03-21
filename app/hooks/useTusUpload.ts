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

interface UploadEntry {
	upload: tus.Upload;
	hasRetriedFreshUpload: boolean;
}

type UploadMap = Record<string, UploadEntry>;

const createUploadId = (): string => {
	return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const isDetailedTusError = (
	error: Error | tus.DetailedError,
): error is tus.DetailedError => {
	return 'originalRequest' in error;
};

const isResumeHeadFailure = (error: Error | tus.DetailedError): boolean => {
	if (!isDetailedTusError(error)) {
		return false;
	}

	return (
		error.originalRequest.getMethod() === 'HEAD' &&
		error.message.includes('failed to resume upload')
	);
};

const removeStoredUpload = (urlStorageKey?: string): void => {
	if (!urlStorageKey || typeof window === 'undefined') {
		return;
	}

	window.localStorage.removeItem(urlStorageKey);
};

const getErrorMessage = (error: Error | tus.DetailedError): string => {
	if (isResumeHeadFailure(error)) {
		return 'No se pudo reanudar la carga anterior. Verifica que el servidor permita HEAD y CORS para TUS.';
	}

	return error.message;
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

			const baseOptions: tus.UploadOptions = {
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
						errorMessage: undefined,
					}));
				},
			};

			const startFreshUpload = (): void => {
				const freshUpload = new tus.Upload(file, {
					...baseOptions,
					storeFingerprintForResuming: false,
					onError: error => {
						console.error('Error en subida:', error);

						updateUpload(id, item => ({
							...item,
							status: 'error',
							errorMessage: getErrorMessage(error),
						}));
					},
					onSuccess: () => {
						updateUpload(id, item => ({
							...item,
							progress: 100,
							bytesUploaded: file.size,
							bytesTotal: file.size,
							status: 'success',
							uploadUrl: freshUpload.url ?? undefined,
							errorMessage: undefined,
						}));
					},
				});

				uploadsRef.current[id] = {
					upload: freshUpload,
					hasRetriedFreshUpload: true,
				};

				updateUpload(id, item => ({
					...item,
					progress: 0,
					bytesUploaded: 0,
					bytesTotal: file.size,
					status: 'uploading',
					errorMessage: undefined,
					uploadUrl: undefined,
				}));

				freshUpload.start();
			};

			const createResumableUpload = (
				previousUpload?: tus.PreviousUpload,
			): tus.Upload => {
				return new tus.Upload(file, {
					...baseOptions,
					onError: error => {
						console.error('Error en subida:', error);

						const uploadEntry = uploadsRef.current[id];

						if (
							previousUpload &&
							isResumeHeadFailure(error) &&
							uploadEntry &&
							!uploadEntry.hasRetriedFreshUpload
						) {
							removeStoredUpload(previousUpload.urlStorageKey);
							startFreshUpload();
							return;
						}

						updateUpload(id, item => ({
							...item,
							status: 'error',
							errorMessage: getErrorMessage(error),
						}));
					},
					onSuccess: () => {
						const activeUpload = uploadsRef.current[id]?.upload;

						updateUpload(id, item => ({
							...item,
							progress: 100,
							bytesUploaded: file.size,
							bytesTotal: file.size,
							status: 'success',
							uploadUrl: activeUpload?.url ?? undefined,
							errorMessage: undefined,
						}));
					},
				});
			};

			const startResumableUpload = (
				upload: tus.Upload,
				previousUpload?: tus.PreviousUpload,
			): void => {
				if (previousUpload) {
					upload.resumeFromPreviousUpload(previousUpload);
				}

				updateUpload(id, item => ({
					...item,
					status: 'uploading',
					errorMessage: undefined,
				}));

				upload.start();
			};

			const resumableUpload = createResumableUpload();

			uploadsRef.current[id] = {
				upload: resumableUpload,
				hasRetriedFreshUpload: false,
			};

			resumableUpload
				.findPreviousUploads()
				.then(previousUploads => {
					const previousUpload = previousUploads[0];

					if (!previousUpload) {
						startResumableUpload(resumableUpload);
						return;
					}

					const resumedUpload = createResumableUpload(previousUpload);

					uploadsRef.current[id] = {
						upload: resumedUpload,
						hasRetriedFreshUpload: false,
					};

					startResumableUpload(resumedUpload, previousUpload);
				})
				.catch((error: unknown) => {
					console.error(
						'No se pudieron buscar subidas previas:',
						error,
					);
					startResumableUpload(resumableUpload);
				});
		},
		[updateUpload],
	);

	const abortUpload = useCallback(
		(id: string) => {
			const upload = uploadsRef.current[id]?.upload;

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
