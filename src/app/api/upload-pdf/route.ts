import { NextRequest, NextResponse } from 'next/server';
import { adminAuth } from '@/lib/firebase-admin';
import { createHash } from 'crypto';

export async function POST(request: NextRequest) {
    console.log("--- New PDF Upload Request ---");
    try {
        const authHeader = request.headers.get('authorization');
        if (!authHeader?.startsWith('Bearer ')) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const token = authHeader.substring(7);
        if (!token || token === 'undefined' || token === 'null') {
            return NextResponse.json({ error: 'Unauthorized: Invalid or missing token' }, { status: 401 });
        }

        await adminAuth.verifyIdToken(token);

        const formData = await request.formData();
        const file = formData.get('file') as File;
        const folder = (formData.get('folder') as string) || 'documents';

        if (!file) {
            return NextResponse.json({ error: 'No file provided' }, { status: 400 });
        }

        const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
            return NextResponse.json({ error: 'File must be a PDF' }, { status: 400 });
        }

        const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
        const apiKey = process.env.CLOUDINARY_API_KEY;
        const apiSecret = process.env.CLOUDINARY_API_SECRET;

        if (!cloudName || !apiKey || !apiSecret) {
            return NextResponse.json({ error: 'Cloudinary not configured' }, { status: 500 });
        }

        // Generate signed upload request for raw resource type (PDFs)
        const timestamp = Math.floor(Date.now() / 1000);
        // For raw uploads, include resource_type in params
        const publicId = `${folder}/brochure-${timestamp}`;
        const paramsToSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}`;
        const signature = createHash('sha1')
            .update(paramsToSign + apiSecret)
            .digest('hex');

        // Build form data for Cloudinary raw upload
        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const base64Data = `data:application/pdf;base64,${buffer.toString('base64')}`;

        const uploadForm = new FormData();
        uploadForm.append('file', base64Data);
        uploadForm.append('api_key', apiKey);
        uploadForm.append('timestamp', String(timestamp));
        uploadForm.append('signature', signature);
        uploadForm.append('folder', folder);
        uploadForm.append('public_id', publicId);

        // Use 'raw' resource_type for PDFs
        const cloudinaryRes = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudName}/raw/upload`,
            { method: 'POST', body: uploadForm }
        );

        const cloudinaryData = await cloudinaryRes.json();

        if (!cloudinaryRes.ok) {
            console.error('Cloudinary PDF upload error:', cloudinaryData);
            return NextResponse.json(
                { error: cloudinaryData.error?.message || 'Cloudinary upload failed' },
                { status: 500 }
            );
        }

        return NextResponse.json({
            message: 'PDF uploaded successfully',
            url: cloudinaryData.secure_url,
            public_id: cloudinaryData.public_id,
        });

    } catch (error: any) {
        console.error('PDF Upload error:', error);
        return NextResponse.json(
            { error: error.message || 'Failed to upload PDF' },
            { status: 500 }
        );
    }
}
