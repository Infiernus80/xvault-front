'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

interface PhotoItem {
	name: string;
	url: string;
	size: number;
	updatedAt: string;
}

interface GalleryDiagnostics {
	totalFilesScanned: number;
	nonJsonCandidates: number;
	jsonPairsFound: number;
	metadataParsed: number;
	imageCandidates: number;
	imageByBinarySignature?: number;
	resolvedByStoragePath?: number;
	fallbackIncludedPairs?: number;
}

const formatBytes = (bytes: number): string => {
	if (bytes === 0) {
		return '0 B';
	}

	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const index = Math.floor(Math.log(bytes) / Math.log(1024));
	const value = bytes / Math.pow(1024, index);

	return `${value.toFixed(2)} ${units[index]}`;
};

export default function PrivateGalleryPage() {
	const [password, setPassword] = useState('');
	const [photos, setPhotos] = useState<PhotoItem[]>([]);
	const [isLoading, setIsLoading] = useState(true);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [isAuthenticated, setIsAuthenticated] = useState(false);
	const [diagnostics, setDiagnostics] = useState<GalleryDiagnostics | null>(
		null,
	);

	const photosCountText = useMemo(() => {
		return `${photos.length} foto${photos.length === 1 ? '' : 's'}`;
	}, [photos.length]);

	const loadPhotos = useCallback(async () => {
		setIsLoading(true);
		setError(null);

		try {
			const response = await fetch('/api/admin/photos', {
				method: 'GET',
				cache: 'no-store',
			});

			if (response.status === 401) {
				setIsAuthenticated(false);
				setPhotos([]);
				return;
			}

			const payload = (await response.json()) as {
				photos?: PhotoItem[];
				diagnostics?: GalleryDiagnostics;
				error?: string;
			};

			if (!response.ok) {
				throw new Error(
					payload.error ?? 'No se pudo cargar la galeria.',
				);
			}

			setIsAuthenticated(true);
			setPhotos(payload.photos ?? []);
			setDiagnostics(payload.diagnostics ?? null);
		} catch (caughtError) {
			const message =
				caughtError instanceof Error
					? caughtError.message
					: 'Error inesperado.';
			setError(message);
		} finally {
			setIsLoading(false);
		}
	}, []);

	useEffect(() => {
		void loadPhotos();
	}, [loadPhotos]);

	const handleLogin = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setIsSubmitting(true);
		setError(null);

		try {
			const response = await fetch('/api/admin/auth', {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
				},
				body: JSON.stringify({ password }),
			});

			const payload = (await response.json()) as { error?: string };

			if (!response.ok) {
				throw new Error(payload.error ?? 'No se pudo iniciar sesion.');
			}

			setPassword('');
			setIsAuthenticated(true);
			await loadPhotos();
		} catch (caughtError) {
			const message =
				caughtError instanceof Error
					? caughtError.message
					: 'Error inesperado.';
			setError(message);
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleLogout = async () => {
		setIsSubmitting(true);
		setError(null);

		try {
			await fetch('/api/admin/auth', {
				method: 'DELETE',
			});
			setPhotos([]);
			setDiagnostics(null);
			setIsAuthenticated(false);
		} finally {
			setIsSubmitting(false);
		}
	};

	if (isLoading) {
		return (
			<main className='min-h-screen bg-slate-950 px-4 py-16 text-slate-100 sm:px-6'>
				<div className='mx-auto max-w-5xl rounded-3xl border border-slate-800 bg-slate-900/60 p-8 text-center'>
					<p className='text-sm text-slate-300'>
						Cargando galeria...
					</p>
				</div>
			</main>
		);
	}

	if (!isAuthenticated) {
		return (
			<main className='min-h-screen bg-slate-950 px-4 py-16 text-slate-100 sm:px-6'>
				<div className='mx-auto max-w-md rounded-3xl border border-slate-800 bg-slate-900/70 p-8 shadow-2xl'>
					<h1 className='text-2xl font-semibold text-white'>
						Galeria privada
					</h1>
					<p className='mt-3 text-sm leading-6 text-slate-300'>
						Ingresa tu contrasena para ver todas las imagenes del
						servidor.
					</p>

					<form className='mt-6 space-y-4' onSubmit={handleLogin}>
						<label className='block'>
							<span className='mb-2 block text-xs font-medium uppercase tracking-wider text-slate-300'>
								Contrasena
							</span>
							<input
								type='password'
								value={password}
								onChange={event =>
									setPassword(event.target.value)
								}
								required
								className='h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 text-sm text-slate-100 outline-none ring-0 transition focus:border-rose-400'
							/>
						</label>

						{error ? (
							<p className='rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-300'>
								{error}
							</p>
						) : null}

						<button
							type='submit'
							disabled={isSubmitting}
							className='inline-flex h-11 w-full items-center justify-center rounded-xl bg-rose-500 px-4 text-sm font-semibold text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60'
						>
							{isSubmitting ? 'Validando...' : 'Entrar'}
						</button>
					</form>
				</div>
			</main>
		);
	}

	return (
		<main className='min-h-screen bg-linear-to-b from-slate-950 via-slate-900 to-slate-950 px-4 py-10 text-slate-100 sm:px-6 lg:px-10'>
			<div className='mx-auto max-w-7xl'>
				<header className='mb-8 flex flex-col gap-4 rounded-3xl border border-slate-800 bg-slate-900/70 p-6 sm:flex-row sm:items-center sm:justify-between'>
					<div>
						<h1 className='text-2xl font-semibold text-white'>
							Galeria privada del servidor
						</h1>
						<p className='mt-2 text-sm text-slate-300'>
							Se encontraron {photosCountText}. Pulsa refrescar
							para ver las ultimas subidas.
						</p>
					</div>

					<div className='flex flex-wrap gap-3'>
						<button
							type='button'
							onClick={() => void loadPhotos()}
							className='inline-flex h-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-950 px-4 text-sm font-medium text-slate-200 transition hover:border-slate-500'
						>
							Refrescar
						</button>
						<button
							type='button'
							onClick={() => void handleLogout()}
							disabled={isSubmitting}
							className='inline-flex h-10 items-center justify-center rounded-xl bg-rose-500 px-4 text-sm font-medium text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60'
						>
							Cerrar sesion
						</button>
					</div>
				</header>

				{error ? (
					<p className='mb-6 rounded-xl border border-red-400/40 bg-red-500/10 px-4 py-3 text-sm text-red-300'>
						{error}
					</p>
				) : null}

				{diagnostics ? (
					<div className='mb-6 rounded-xl border border-slate-700 bg-slate-900/60 px-4 py-3'>
						<p className='text-xs text-slate-300'>
							Diagnostico: escaneados{' '}
							{diagnostics.totalFilesScanned}, candidatos{' '}
							{diagnostics.nonJsonCandidates}, pares json{' '}
							{diagnostics.jsonPairsFound}, metadata valida{' '}
							{diagnostics.metadataParsed}, imagenes detectadas{' '}
							{diagnostics.imageCandidates}, por firma binaria{' '}
							{diagnostics.imageByBinarySignature ?? 0}, usando
							Storage.Path{' '}
							{diagnostics.resolvedByStoragePath ?? 0}, fallback
							pares {diagnostics.fallbackIncludedPairs ?? 0}.
						</p>
					</div>
				) : null}

				{photos.length === 0 ? (
					<div className='rounded-3xl border border-dashed border-slate-700 bg-slate-900/40 px-8 py-14 text-center'>
						<p className='text-sm text-slate-300'>
							No hay imagenes disponibles en el directorio
							configurado.
						</p>
					</div>
				) : (
					<section className='grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'>
						{photos.map(photo => (
							<article
								key={`${photo.url}-${photo.updatedAt}`}
								className='overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70'
							>
								<img
									src={photo.url}
									alt={photo.name}
									loading='lazy'
									className='h-52 w-full bg-slate-950 object-cover'
								/>
								<div className='space-y-1 p-3'>
									<p className='truncate text-sm font-medium text-slate-100'>
										{photo.name}
									</p>
									<p className='text-xs text-slate-400'>
										{formatBytes(photo.size)}
									</p>
									<p className='text-xs text-slate-500'>
										{new Date(
											photo.updatedAt,
										).toLocaleString('es-MX')}
									</p>
								</div>
							</article>
						))}
					</section>
				)}
			</div>
		</main>
	);
}
