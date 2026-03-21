import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
	ADMIN_SESSION_COOKIE,
	createSessionToken,
	getAdminPassword,
	isValidAdminPassword,
} from '@/app/lib/adminAuth';

interface LoginBody {
	password?: string;
}

export async function POST(request: Request) {
	const adminPassword = getAdminPassword();

	if (!adminPassword) {
		return NextResponse.json(
			{
				error: 'ADMIN_GALLERY_PASSWORD no esta configurada en el servidor.',
			},
			{ status: 500 },
		);
	}

	const body = (await request.json()) as LoginBody;
	const submittedPassword = body.password?.trim() ?? '';

	if (!submittedPassword || !isValidAdminPassword(submittedPassword)) {
		return NextResponse.json(
			{ error: 'Contrasena incorrecta.' },
			{ status: 401 },
		);
	}

	const cookieStore = await cookies();
	cookieStore.set({
		name: ADMIN_SESSION_COOKIE,
		value: createSessionToken(adminPassword),
		httpOnly: true,
		sameSite: 'strict',
		secure: process.env.NODE_ENV === 'production',
		path: '/',
		maxAge: 60 * 60 * 24 * 7,
	});

	return NextResponse.json({ ok: true });
}

export async function DELETE() {
	const cookieStore = await cookies();
	cookieStore.delete(ADMIN_SESSION_COOKIE);

	return NextResponse.json({ ok: true });
}
