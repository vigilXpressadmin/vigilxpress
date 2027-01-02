import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireRole, roleErrorResponse } from '@/lib/auth/require-role';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  PaymentVerificationError,
  verifyStoredPayment,
} from '@/lib/payments/paystack-verification';

const requestSchema = z.object({
  reference: z.string().trim().min(1).max(120),
  orderId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { user } = await requireRole('customer');
    let input: z.infer<typeof requestSchema>;
    try {
      input = requestSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json({ error: 'A valid payment reference is required.' }, { status: 400 });
      }
      return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: allowed, error: rateLimitError } = await admin.rpc('consume_api_rate_limit', {
      p_bucket: `payments:verify:${user.id}`,
      p_limit: 10,
      p_window_seconds: 60,
    });
    if (rateLimitError) throw new Error(`Unable to check payment rate limit: ${rateLimitError.message}`);
    if (allowed !== true) {
      return NextResponse.json({ error: 'Too many verification attempts. Try again shortly.' }, {
        status: 429,
        headers: { 'Retry-After': '60' },
      });
    }

    return NextResponse.json(
      await verifyStoredPayment(input.reference, user.id, input.orderId)
    );
  } catch (error) {
    const authResponse = roleErrorResponse(error);
    if (authResponse) return authResponse;
    if (error instanceof PaymentVerificationError) {
      return NextResponse.json({
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      }, { status: error.status });
    }
    console.error('Payment verification failed:', error);
    return NextResponse.json({
      error: "We couldn't verify this payment right now. Please refresh and try again.",
    }, { status: 500 });
  }
}
