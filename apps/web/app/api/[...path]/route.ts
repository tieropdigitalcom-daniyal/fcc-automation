import { NextResponse } from 'next/server';
export const dynamic = 'force-dynamic';
export function GET() { return NextResponse.json({ detail: 'The simulated API has been retired. Use the file workbench at / and /api/studio.' }, { status: 410 }); }
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
