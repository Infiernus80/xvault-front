import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/app/lib/adminAuth';

interface PhotoItem {
	name: string;
	url: string;
	size: number;
	updatedAt: string;
}

interface TusMetadata {
	filename?: string;
	originalName?: string;
	filetype?: string;
	mimeType?: string;
	contentType?: string;
}

interface TusInfoLike {
	metadata?: TusMetadata;
	MetaData?: TusMetadata;
	Upload?: {
		MetaData?: TusMetadata;
		metadata?: TusMetadata;
	};
	Data?: {
		Metadata?: TusMetadata;
		MetaData?: TusMetadata;
		metadata?: TusMetadata;
	};
}

const toPosixPath = (value: string): string => value.replace(/\\/g, '/');

const joinUrl = (baseUrl: string, relativePath: string): string => {
	const cleanBase = baseUrl.replace(/\/+$/, '');
	const cleanPath = relativePath
		.split(/[\\/]/)
		.map(segment => encodeURIComponent(segment))
		.join('/');

	return `${cleanBase}/${cleanPath}`;
};

const collectFiles = async (dirPath: string): Promise<string[]> => {
	const entries = await readdir(dirPath, { withFileTypes: true });
	const files: string[] = [];

	for (const entry of entries) {
		const fullPath = path.join(dirPath, entry.name);

		if (entry.isDirectory()) {
			const nestedFiles = await collectFiles(fullPath);
			files.push(...nestedFiles);
			continue;
		}

		if (entry.isFile()) {
			files.push(fullPath);
		}
	}

	return files;
};

const isImageMime = (value?: string): boolean => {
	if (!value) {
		return false;
	}

	return value.toLowerCase().startsWith('image/');
};

const parseJsonFile = async (filePath: string): Promise<TusInfoLike | null> => {
	try {
		const raw = await readFile(filePath, 'utf8');
		return JSON.parse(raw) as TusInfoLike;
	} catch {
		return null;
	}
};

const getMetadataFromTusJson = (payload: TusInfoLike | null): TusMetadata => {
	if (!payload) {
		return {};
	}

	return (
		payload.metadata ??
		payload.MetaData ??
		payload.Upload?.MetaData ??
		payload.Upload?.metadata ??
		payload.Data?.Metadata ??
		payload.Data?.MetaData ??
		payload.Data?.metadata ??
		{}
	);
};

export async function GET() {
	const isAuthenticated = await isAdminAuthenticated();

	if (!isAuthenticated) {
		return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
	}

	const uploadsDir = process.env.ADMIN_GALLERY_UPLOADS_DIR;
	const publicBaseUrl = process.env.ADMIN_GALLERY_PUBLIC_BASE_URL;

	if (!uploadsDir || !publicBaseUrl) {
		return NextResponse.json(
			{
				error: 'Configura ADMIN_GALLERY_UPLOADS_DIR y ADMIN_GALLERY_PUBLIC_BASE_URL en el servidor.',
			},
			{ status: 500 },
		);
	}

	try {
		const absoluteUploadsDir = path.resolve(uploadsDir);
		const files = await collectFiles(absoluteUploadsDir);
		const fileSet = new Set(files);

		const photos: PhotoItem[] = [];

		for (const filePath of files) {
			const extension = path.extname(filePath);

			if (extension.toLowerCase() === '.json') {
				continue;
			}

			const metadataJsonPath = `${filePath}.json`;

			if (!fileSet.has(metadataJsonPath)) {
				continue;
			}

			const metadataPayload = await parseJsonFile(metadataJsonPath);
			const metadata = getMetadataFromTusJson(metadataPayload);
			const mimeType =
				metadata.filetype ?? metadata.mimeType ?? metadata.contentType;

			if (!isImageMime(mimeType)) {
				continue;
			}

			const fileStats = await stat(filePath);
			const relativePath = toPosixPath(
				path.relative(absoluteUploadsDir, filePath),
			);
			const displayName = metadata.originalName ?? metadata.filename;

			photos.push({
				name: displayName || path.basename(filePath),
				url: joinUrl(publicBaseUrl, relativePath),
				size: fileStats.size,
				updatedAt: fileStats.mtime.toISOString(),
			});
		}

		photos.sort(
			(a, b) =>
				new Date(b.updatedAt).getTime() -
				new Date(a.updatedAt).getTime(),
		);

		return NextResponse.json({ photos });
	} catch (error) {
		console.error('Error listando fotos del servidor:', error);
		return NextResponse.json(
			{ error: 'No se pudieron cargar las fotos del servidor.' },
			{ status: 500 },
		);
	}
}
