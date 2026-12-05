import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json(
    { success: false, error: 'Local logo copy utility is disabled in deployed builds.' },
    { status: 410 }
  );
}
