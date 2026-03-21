import { open, readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { isAdminAuthenticated } from '@/app/lib/adminAuth';

interface PhotoItem {
	name: string;
	url: string;
	size: number;
	updatedAt: string;
	type: 'image' | 'video' | 'pdf' | 'other';
}

interface GalleryDiagnostics {
	totalFilesScanned: number;
	nonJsonCandidates: number;
	jsonPairsFound: number;
	metadataParsed: number;
	mediaCandidates: number;
	imageByBinarySignature: number;
	resolvedByStoragePath: number;
	fallbackIncludedPairs: number;
}

interface TusMetadata {
	filename?: string;
	originalName?: string;
	filetype?: string;
	mimeType?: string;
	contentType?: string;
}

interface TusInfoLike {
	'Upload-Metadata'?: string | TusMetadata;
	Metadata?: TusMetadata;
	metadata?: TusMetadata;
	MetaData?: TusMetadata;
	Storage?: {
		Path?: string;
		path?: string;
	};
	storage?: {
		Path?: string;
		path?: string;
	};
	StoragePath?: string;
	storagePath?: string;
	Upload?: {
		MetaData?: TusMetadata;
		metadata?: TusMetadata;
		Metadata?: TusMetadata;
	};
	Data?: {
		Metadata?: TusMetadata;
		MetaData?: TusMetadata;
		metadata?: TusMetadata;
	};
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
	'.heic',
	'.heif',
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

const isImageMime = (value?: string): boolean => {
	if (!value) {
		return false;
	}

	const normalized = value.trim().toLowerCase();

	return normalized.startsWith('image/');
};

const hasImageExtension = (filename?: string): boolean => {
	if (!filename) {
		return false;
	}

	const extension = path.extname(filename).toLowerCase();

	return IMAGE_EXTENSIONS.has(extension);
};

const startsWithBytes = (buffer: Buffer, bytes: number[]): boolean => {
	if (buffer.length < bytes.length) {
		return false;
	}

	for (let index = 0; index < bytes.length; index += 1) {
		if (buffer[index] !== bytes[index]) {
			return false;
		}
	}

	return true;
};

const isLikelyImageBySignature = (buffer: Buffer): boolean => {
	if (startsWithBytes(buffer, [0xff, 0xd8, 0xff])) {
		return true;
	}

	if (
		startsWithBytes(
			buffer,
			[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
		)
	) {
		return true;
	}

	if (startsWithBytes(buffer, [0x47, 0x49, 0x46, 0x38])) {
		return true;
	}

	if (startsWithBytes(buffer, [0x42, 0x4d])) {
		return true;
	}

	if (
		startsWithBytes(buffer, [0x49, 0x49, 0x2a, 0x00]) ||
		startsWithBytes(buffer, [0x4d, 0x4d, 0x00, 0x2a])
	) {
		return true;
	}

	if (
		buffer.length >= 12 &&
		buffer.toString('ascii', 0, 4) === 'RIFF' &&
		buffer.toString('ascii', 8, 12) === 'WEBP'
	) {
		return true;
	}

	if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
		const brand = buffer.toString('ascii', 8, 12).toLowerCase();

		if (['avif', 'heic', 'heix', 'hevc', 'hevx', 'mif1'].includes(brand)) {
			return true;
		}
	}

	return false;
};

const readFileHeader = async (
	filePath: string,
	bytesToRead: number,
): Promise<Buffer | null> => {
	let fileHandle: Awaited<ReturnType<typeof open>> | undefined;

	try {
		fileHandle = await open(filePath, 'r');
		const buffer = Buffer.alloc(bytesToRead);
		const { bytesRead } = await fileHandle.read(buffer, 0, bytesToRead, 0);

		if (bytesRead <= 0) {
			return null;
		}

		return buffer.subarray(0, bytesRead);
	} catch {
		return null;
	} finally {
		if (fileHandle) {
			await fileHandle.close();
		}
	}
};

const parseJsonFile = async (filePath: string): Promise<TusInfoLike | null> => {
	try {
		const raw = await readFile(filePath, 'utf8');
		return JSON.parse(raw) as TusInfoLike;
	} catch {
		return null;
	}
};

const fileExists = async (filePath: string): Promise<boolean> => {
	try {
		const fileInfo = await stat(filePath);
		return fileInfo.isFile();
	} catch {
		return false;
	}
};

const getStoragePathFromPayload = (
	payload: TusInfoLike | null,
): string | null => {
	if (!payload) {
		return null;
	}

	return (
		payload.Storage?.Path ??
		payload.Storage?.path ??
		payload.storage?.Path ??
		payload.storage?.path ??
		payload.StoragePath ??
		payload.storagePath ??
		null
	);
};

const resolveContentPath = async (
	payload: TusInfoLike | null,
	absoluteUploadsDir: string,
	fallbackPath: string,
): Promise<{ contentPath: string; usedStoragePath: boolean }> => {
	const rawStoragePath = getStoragePathFromPayload(payload);

	if (!rawStoragePath) {
		return { contentPath: fallbackPath, usedStoragePath: false };
	}

	const decodedStoragePath =
		maybeDecodeBase64(rawStoragePath) ?? rawStoragePath;
	const normalizedStoragePath = decodedStoragePath.replace(/\\/g, '/');
	const candidates = [
		path.resolve(absoluteUploadsDir, normalizedStoragePath),
		path.resolve(path.dirname(fallbackPath), normalizedStoragePath),
		path.resolve(normalizedStoragePath),
	];

	for (const candidatePath of candidates) {
		if (await fileExists(candidatePath)) {
			return { contentPath: candidatePath, usedStoragePath: true };
		}
	}

	return { contentPath: fallbackPath, usedStoragePath: false };
};

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const maybeDecodeBase64 = (value?: string): string | undefined => {
	if (!value) {
		return undefined;
	}

	const trimmed = value.trim();

	if (trimmed.length === 0) {
		return undefined;
	}

	const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/');
	const paddingLength = (4 - (normalized.length % 4)) % 4;
	const padded = normalized + '='.repeat(paddingLength);

	if (!BASE64_PATTERN.test(padded)) {
		return trimmed;
	}

	try {
		const decoded = Buffer.from(padded, 'base64').toString('utf8');

		if (!decoded || /\uFFFD/.test(decoded)) {
			return trimmed;
		}

		return decoded;
	} catch {
		return trimmed;
	}
};

const normalizeMetadata = (metadata: TusMetadata): TusMetadata => {
	return {
		filename: maybeDecodeBase64(metadata.filename),
		originalName: maybeDecodeBase64(metadata.originalName),
		filetype: maybeDecodeBase64(metadata.filetype),
		mimeType: maybeDecodeBase64(metadata.mimeType),
		contentType: maybeDecodeBase64(metadata.contentType),
	};
};

const parseMetadataHeaderString = (value: string): TusMetadata => {
	const parsed: TusMetadata = {};
	const entries = value
		.split(',')
		.map(part => part.trim())
		.filter(Boolean);

	for (const entry of entries) {
		const separatorIndex = entry.indexOf(' ');

		if (separatorIndex <= 0) {
			continue;
		}

		const key = entry.slice(0, separatorIndex).trim();
		const rawValue = entry.slice(separatorIndex + 1).trim();

		if (!key || !rawValue) {
			continue;
		}

		const decodedValue = maybeDecodeBase64(rawValue) ?? rawValue;

		if (key === 'filename') {
			parsed.filename = decodedValue;
		}

		if (key === 'originalName') {
			parsed.originalName = decodedValue;
		}

		if (key === 'filetype') {
			parsed.filetype = decodedValue;
		}

		if (key === 'mimeType') {
			parsed.mimeType = decodedValue;
		}

		if (key === 'contentType') {
			parsed.contentType = decodedValue;
		}
	}

	return parsed;
};

const isObjectRecord = (value: unknown): value is Record<string, unknown> => {
	return typeof value === 'object' && value !== null;
};

const findMetadataInObject = (input: unknown): TusMetadata | null => {
	if (!isObjectRecord(input)) {
		return null;
	}

	const current = input as Record<string, unknown>;
	const metadataKeys = [
		'metadata',
		'MetaData',
		'Metadata',
		'Upload-Metadata',
	];

	for (const key of metadataKeys) {
		const candidate = current[key];

		if (isObjectRecord(candidate)) {
			return candidate as TusMetadata;
		}

		if (typeof candidate === 'string' && key === 'Upload-Metadata') {
			const parsedMetadata = parseMetadataHeaderString(candidate);

			if (Object.keys(parsedMetadata).length > 0) {
				return parsedMetadata;
			}
		}
	}

	for (const value of Object.values(current)) {
		const nested = findMetadataInObject(value);

		if (nested) {
			return nested;
		}
	}

	return null;
};

const getMetadataFromTusJson = (payload: TusInfoLike | null): TusMetadata => {
	if (!payload) {
		return {};
	}

	const directMetadata =
		(typeof payload['Upload-Metadata'] === 'string'
			? parseMetadataHeaderString(payload['Upload-Metadata'])
			: payload['Upload-Metadata']) ??
		payload.Metadata ??
		payload.metadata ??
		payload.MetaData ??
		payload.Upload?.Metadata ??
		payload.Upload?.MetaData ??
		payload.Upload?.metadata ??
		payload.Data?.Metadata ??
		payload.Data?.MetaData ??
		payload.Data?.metadata;

	if (directMetadata) {
		return normalizeMetadata(directMetadata);
	}

	const discoveredMetadata = findMetadataInObject(payload);

	if (!discoveredMetadata) {
		return {};
	}

	return normalizeMetadata(discoveredMetadata);
};

const isSupportedMime = (value?: string): boolean => {
	if (!value) {
		return false;
	}

	const normalized = value.trim().toLowerCase();

	return (
		normalized.startsWith('image/') ||
		normalized.startsWith('video/') ||
		normalized === 'application/pdf'
	);
};

const getTypeFromMime = (value?: string): PhotoItem['type'] => {
	if (!value) {
		return 'other';
	}

	const normalized = value.trim().toLowerCase();

	if (normalized.startsWith('image/')) {
		return 'image';
	}

	if (normalized.startsWith('video/')) {
		return 'video';
	}

	if (normalized === 'application/pdf') {
		return 'pdf';
	}

	return 'other';
};

const getTypeFromExtension = (filename?: string): PhotoItem['type'] => {
	if (!filename) {
		return 'other';
	}

	const ext = path.extname(filename).toLowerCase();

	if (
		[
			'.jpg',
			'.jpeg',
			'.png',
			'.gif',
			'.webp',
			'.avif',
			'.bmp',
			'.tiff',
			'.svg',
			'.heic',
			'.heif',
		].includes(ext)
	) {
		return 'image';
	}

	if (
		[
			'.mp4',
			'.mov',
			'.avi',
			'.mkv',
			'.webm',
			'.hevc',
			'.wmv',
			'.flv',
			'.m4v',
		].includes(ext)
	) {
		return 'video';
	}

	if (ext === '.pdf') {
		return 'pdf';
	}

	return 'other';
};

const getMediaTypeFromSignature = (buffer: Buffer): PhotoItem['type'] => {
	if (isLikelyImageBySignature(buffer)) {
		return 'image';
	}

	if (buffer.toString('ascii', 0, 4) === '%PDF') {
		return 'pdf';
	}

	if (buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp') {
		return 'video';
	}

	if (
		buffer.length >= 12 &&
		buffer.toString('ascii', 0, 4) === 'RIFF' &&
		buffer.toString('ascii', 8, 12) === 'WEBP'
	) {
		return 'image';
	}

	return 'other';
};

const getMediaTypeFromMetadata = (metadata: TusMetadata): PhotoItem['type'] => {
	const mimeType =
		metadata.filetype ?? metadata.mimeType ?? metadata.contentType;

	if (isSupportedMime(mimeType)) {
		return getTypeFromMime(mimeType);
	}

	const metadataName = metadata.originalName ?? metadata.filename;
	const extType = getTypeFromExtension(metadataName);

	return extType;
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
		const diagnostics: GalleryDiagnostics = {
			totalFilesScanned: files.length,
			nonJsonCandidates: 0,
			jsonPairsFound: 0,
			metadataParsed: 0,
			mediaCandidates: 0,
			imageByBinarySignature: 0,
			resolvedByStoragePath: 0,
			fallbackIncludedPairs: 0,
		};

		const photos: PhotoItem[] = [];
		const fallbackPairs: PhotoItem[] = [];

		for (const filePath of files) {
			const extension = path.extname(filePath);

			if (extension.toLowerCase() === '.json') {
				continue;
			}

			diagnostics.nonJsonCandidates += 1;

			const metadataJsonPath = `${filePath}.json`;

			if (!fileSet.has(metadataJsonPath)) {
				continue;
			}

			diagnostics.jsonPairsFound += 1;

			const metadataPayload = await parseJsonFile(metadataJsonPath);
			const metadata = getMetadataFromTusJson(metadataPayload);
			const { contentPath, usedStoragePath } = await resolveContentPath(
				metadataPayload,
				absoluteUploadsDir,
				filePath,
			);

			if (usedStoragePath) {
				diagnostics.resolvedByStoragePath += 1;
			}

			if (Object.keys(metadata).length > 0) {
				diagnostics.metadataParsed += 1;
			}

			let mediaType = getMediaTypeFromMetadata(metadata);
			const isImage = mediaType === 'image';

			if (mediaType === 'other') {
				const header = await readFileHeader(contentPath, 32);
				if (header) {
					mediaType = getMediaTypeFromSignature(header);
					if (mediaType === 'image') {
						diagnostics.imageByBinarySignature += 1;
					}
				}
			}

			if (mediaType !== 'other') {
				diagnostics.mediaCandidates += 1;
			}

			const fileStats = await stat(contentPath);
			const relativePath = toPosixPath(
				path.relative(absoluteUploadsDir, filePath),
			);
			const displayName = metadata.originalName ?? metadata.filename;
			const photoItem: PhotoItem = {
				name: displayName || path.basename(filePath),
				url: joinUrl(publicBaseUrl, relativePath),
				size: fileStats.size,
				updatedAt: fileStats.mtime.toISOString(),
				type: mediaType,
			};

			if (mediaType === 'other') {
				fallbackPairs.push(photoItem);
				continue;
			}

			if (mediaType === 'image') {
				diagnostics.imageByBinarySignature += 0;
			}

			photos.push(photoItem);
		}

		if (photos.length === 0 && fallbackPairs.length > 0) {
			photos.push(...fallbackPairs);
			diagnostics.fallbackIncludedPairs = fallbackPairs.length;
		}

		photos.sort(
			(a, b) =>
				new Date(b.updatedAt).getTime() -
				new Date(a.updatedAt).getTime(),
		);

		return NextResponse.json({ photos, diagnostics });
	} catch (error) {
		console.error('Error listando fotos del servidor:', error);
		return NextResponse.json(
			{
				error: 'No se pudieron cargar las fotos del servidor.',
				detail:
					error instanceof Error
						? error.message
						: 'Error desconocido.',
			},
			{ status: 500 },
		);
	}
}
