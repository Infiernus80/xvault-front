import { createHash, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';

export const ADMIN_SESSION_COOKIE = 'xv_admin_gallery_session';

const hashValue = (value: string): string => {
	return createHash('sha256').update(value).digest('hex');
};

const safeEqual = (a: string, b: string): boolean => {
	const left = Buffer.from(a);
	const right = Buffer.from(b);

	if (left.length !== right.length) {
		return false;
	}

	return timingSafeEqual(left, right);
};

export const getAdminPassword = (): string | null => {
	const value = process.env.ADMIN_GALLERY_PASSWORD;

	if (!value) {
		return null;
	}

	return value;
};

export const createSessionToken = (password: string): string => {
	return hashValue(`admin-gallery:${password}`);
};

export const isValidAdminPassword = (password: string): boolean => {
	const adminPassword = getAdminPassword();

	if (!adminPassword) {
		return false;
	}

	return safeEqual(password, adminPassword);
};

export const isAdminAuthenticated = async (): Promise<boolean> => {
	const adminPassword = getAdminPassword();

	if (!adminPassword) {
		return false;
	}

	const store = await cookies();
	const sessionCookie = store.get(ADMIN_SESSION_COOKIE)?.value;

	if (!sessionCookie) {
		return false;
	}

	return safeEqual(sessionCookie, createSessionToken(adminPassword));
};
