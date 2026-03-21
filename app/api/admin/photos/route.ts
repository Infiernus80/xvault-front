import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/app/lib/adminAuth';

interface PhotoItem {
	name: string;
	url: string;
	size: number;
	updatedAt: string;
}

const IMAGE_EXTENSIONS = new Set([
	'.jpg',
	'.jpeg',
	'.png',
	'.gif',
	'.webp',
	'.avif',
	'.bmp',
	'.tiff',
	'.svg',
]);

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

		const photos: PhotoItem[] = [];

		for (const filePath of files) {
			const extension = path.extname(filePath).toLowerCase();

			if (!IMAGE_EXTENSIONS.has(extension)) {
				continue;
			}

			const fileStats = await stat(filePath);
			const relativePath = toPosixPath(
				path.relative(absoluteUploadsDir, filePath),
			);

			photos.push({
				name: path.basename(filePath),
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
