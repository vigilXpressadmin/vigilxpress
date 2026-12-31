import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { supabase } = await requireRole('admin');
    const { id } = await context.params;
    if (!z.string().uuid().safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid application ID.' }, { status: 400 });
    }

    const { data: application, error: applicationError } = await supabase
      .from('partner_applications')
      .select('id, type, photo_paths, details')
      .eq('id', id)
      .maybeSingle();
    if (applicationError) throw applicationError;
    if (!application) return NextResponse.json({ error: 'Application not found.' }, { status: 404 });

    let docs: Array<{ label: string; path: string }> = [];
    let bucket = 'partner-applications';
    if (application.type === 'rider') {
      const details = application.details as { rider_id?: unknown } | null;
      const riderId = z.string().uuid().safeParse(details?.rider_id);
      if (!riderId.success) return NextResponse.json({ documents: [] });
      bucket = 'rider-documents';
      const { data, error } = await supabase
        .from('rider_documents')
        .select('type, storage_path')
        .eq('rider_id', riderId.data)
        .order('created_at', { ascending: false });
      if (error) throw error;
      docs = (data || []).map((document) => ({ label: document.type, path: document.storage_path }));
    } else {
      const photoPaths = (application.photo_paths || []) as string[];
      docs = photoPaths.map((path, index) => ({ label: `Document ${index + 1}`, path }));
    }

    const adminClient = createAdminClient();
    const { data: signed, error: signedError } = docs.length
      ? await adminClient.storage.from(bucket).createSignedUrls(docs.map((document) => document.path), 300)
      : { data: [], error: null };
    if (signedError) throw signedError;

    return NextResponse.json({
      documents: docs.map((document, index) => ({
        label: document.label,
        url: signed?.[index]?.signedUrl || null,
      })).filter((document) => document.url),
    });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Admin application documents GET error:', error);
    return NextResponse.json({ error: 'Could not load application documents.' }, { status: 500 });
  }
}
