'use client';

import type { ChangeEvent } from 'react';
import { useCallback } from 'react';
import { useTusUpload } from '../hooks/useTusUpload';

const formatBytes = (bytes: number): string => {
	if (bytes === 0) {
		return '0 B';
	}

	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	const index = Math.floor(Math.log(bytes) / Math.log(1024));
	const value = bytes / Math.pow(1024, index);

	return `${value.toFixed(2)} ${units[index]}`;
};

const getStatusClasses = (status: string): string => {
	switch (status) {
		case 'success':
			return 'bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200';
		case 'error':
			return 'bg-red-100 text-red-700 ring-1 ring-red-200';
		case 'aborted':
			return 'bg-amber-100 text-amber-700 ring-1 ring-amber-200';
		case 'uploading':
			return 'bg-sky-100 text-sky-700 ring-1 ring-sky-200';
		default:
			return 'bg-slate-100 text-slate-700 ring-1 ring-slate-200';
	}
};

export const FileUploaderSection = () => {
	const { uploads, startUpload, abortUpload, clearFinished } = useTusUpload();

	const handleFiles = useCallback(
		(event: ChangeEvent<HTMLInputElement>): void => {
			const files = event.target.files;

			if (!files || files.length === 0) {
				return;
			}

			Array.from(files).forEach((file: File) => {
				startUpload({
					file,
					metadata: {
						originalName: file.name,
					},
				});
			});

			event.target.value = '';
		},
		[startUpload],
	);

	return (
		<section
			id='galeria-upload'
			className='relative overflow-hidden bg-gradient-to-b from-rose-50 via-white to-pink-50 px-4 py-16 sm:px-6 lg:px-8'
		>
			<div className='mx-auto max-w-6xl'>
				<div className='mb-10 text-center'>
					<p className='text-sm font-medium uppercase tracking-[0.3em] text-rose-400'>
						Comparte tus recuerdos
					</p>
					<h2 className='mt-3 text-3xl font-semibold tracking-tight text-slate-800 sm:text-4xl'>
						Sube tus fotos y videos del evento
					</h2>
					<p className='mx-auto mt-4 max-w-2xl text-sm leading-7 text-slate-600 sm:text-base'>
						Aquí podrás compartir los mejores momentos de los XV.
						Selecciona uno o varios archivos y súbelos de forma
						segura.
					</p>
				</div>

				<div className='grid gap-6 lg:grid-cols-[1.1fr_0.9fr]'>
					<div className='rounded-[2rem] border border-rose-100 bg-white/90 p-6 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8'>
						<div className='mb-6'>
							<h3 className='text-xl font-semibold text-slate-800'>
								Selecciona tus archivos
							</h3>
							<p className='mt-2 text-sm leading-6 text-slate-500'>
								Puedes subir imágenes y videos para conservar
								los recuerdos de esta noche tan especial.
							</p>
						</div>

						<label className='group flex min-h-[220px] cursor-pointer flex-col items-center justify-center rounded-[1.75rem] border-2 border-dashed border-rose-200 bg-gradient-to-br from-rose-50 to-pink-50 px-6 py-10 text-center transition duration-300 hover:border-rose-300 hover:from-rose-100 hover:to-pink-100'>
							<div className='flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-rose-100'>
								<svg
									className='h-8 w-8 text-rose-400'
									viewBox='0 0 24 24'
									fill='none'
									stroke='currentColor'
									strokeWidth='1.8'
								>
									<path
										strokeLinecap='round'
										strokeLinejoin='round'
										d='M12 16V4m0 0-4 4m4-4 4 4M5 16v1a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-1'
									/>
								</svg>
							</div>

							<span className='mt-5 text-base font-semibold text-slate-800'>
								Toca aquí para elegir archivos
							</span>
							<span className='mt-2 text-sm text-slate-500'>
								Sube varias fotos o videos al mismo tiempo
							</span>

							<input
								type='file'
								multiple
								onChange={handleFiles}
								className='hidden'
							/>
						</label>

						<div className='mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
							<p className='text-xs text-slate-500'>
								Las cargas se pueden reanudar si la conexión se
								interrumpe.
							</p>

							<button
								type='button'
								onClick={clearFinished}
								className='inline-flex h-11 items-center justify-center rounded-xl bg-slate-900 px-5 text-sm font-medium text-white transition hover:bg-slate-800'
							>
								Limpiar terminados
							</button>
						</div>
					</div>

					<div className='rounded-[2rem] border border-rose-100 bg-white/90 p-6 shadow-[0_20px_60px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8'>
						<h3 className='text-xl font-semibold text-slate-800'>
							Estado de carga
						</h3>
						<p className='mt-2 text-sm leading-6 text-slate-500'>
							Aquí verás el progreso de cada archivo.
						</p>

						<div className='mt-6 grid gap-4'>
							{uploads.length === 0 ? (
								<div className='rounded-[1.5rem] border border-dashed border-slate-200 bg-slate-50 px-6 py-10 text-center'>
									<p className='text-sm text-slate-500'>
										Aún no hay archivos en proceso.
									</p>
								</div>
							) : (
								uploads.map(upload => (
									<article
										key={upload.id}
										className='rounded-[1.5rem] border border-slate-200 bg-white p-4 shadow-sm'
									>
										<div className='flex items-start justify-between gap-4'>
											<div className='min-w-0 flex-1'>
												<div className='flex flex-wrap items-center gap-2'>
													<h4 className='truncate text-sm font-semibold text-slate-800 sm:text-base'>
														{upload.file.name}
													</h4>

													<span
														className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold capitalize ${getStatusClasses(upload.status)}`}
													>
														{upload.status}
													</span>
												</div>

												<p className='mt-1 text-xs text-slate-500 sm:text-sm'>
													{formatBytes(
														upload.bytesUploaded,
													)}{' '}
													/{' '}
													{formatBytes(
														upload.bytesTotal,
													)}
												</p>
											</div>

											<div className='shrink-0 text-right'>
												<span className='text-sm font-bold text-slate-800 sm:text-base'>
													{upload.progress}%
												</span>
											</div>
										</div>

										<div className='mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-200'>
											<div
												className='h-full rounded-full bg-gradient-to-r from-rose-400 to-pink-500 transition-all duration-300'
												style={{
													width: `${upload.progress}%`,
												}}
											/>
										</div>

										<div className='mt-4 flex flex-col gap-3'>
											{upload.uploadUrl ? (
												<div className='rounded-xl bg-slate-50 p-3'>
													<p className='mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500'>
														URL tus
													</p>
													<p className='break-all text-xs text-slate-700 sm:text-sm'>
														{upload.uploadUrl}
													</p>
												</div>
											) : null}

											{upload.errorMessage ? (
												<div className='rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700'>
													<strong>Error:</strong>{' '}
													{upload.errorMessage}
												</div>
											) : null}

											{upload.status === 'uploading' ? (
												<div>
													<button
														type='button'
														onClick={(): void =>
															abortUpload(
																upload.id,
															)
														}
														className='inline-flex h-10 items-center justify-center rounded-xl border border-red-200 bg-white px-4 text-sm font-medium text-red-600 transition hover:bg-red-50'
													>
														Cancelar
													</button>
												</div>
											) : null}
										</div>
									</article>
								))
							)}
						</div>
					</div>
				</div>
			</div>
		</section>
	);
};
