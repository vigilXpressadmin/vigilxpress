import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getMerchantContext } from '@/lib/merchant/server';
import { roleErrorResponse } from '@/lib/auth/require-role';
import { canMerchantTransition } from '@/lib/merchant/order-rules';

const uuidSchema = z.string().uuid('Invalid order ID.');

const transitionSchema = z.object({
  toStatus: z.enum(['MERCHANT_ACCEPTED', 'REJECTED', 'PREPARING', 'READY_FOR_PICKUP', 'accepted', 'preparing', 'ready_for_pickup']),
  prepTimeMinutes: z.number().int().min(5).max(120).optional(),
  reason: z.string().trim().max(200).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await getMerchantContext();
    const { id } = await context.params;
    const idCheck = uuidSchema.safeParse(id);
    if (!idCheck.success) {
      return NextResponse.json({ error: 'Invalid order ID.' }, { status: 400 });
    }

    if (ctx.merchant.approval_status !== 'approved') {
      return NextResponse.json(
        { error: 'Your merchant account must be approved before you can handle orders.' },
        { status: 403 }
      );
    }

    let body: z.infer<typeof transitionSchema>;
    try {
      body = transitionSchema.parse(await request.json());
    } catch (error) {
      if (error instanceof z.ZodError) {
        return NextResponse.json(
          { error: error.issues[0]?.message || 'Invalid order update.' },
          { status: 400 }
        );
      }
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    // Fetch current order via RLS-scoped caller client to give friendly pre-check errors
    const { data: currentOrder, error: orderError } = await ctx.supabase
      .from('orders')
      .select('id, status, merchant_id')
      .eq('id', id)
      .eq('merchant_id', ctx.merchant.id)
      .maybeSingle();

    if (orderError) {
      return NextResponse.json({ error: 'Could not check order status.' }, { status: 500 });
    }
    if (!currentOrder) {
      return NextResponse.json({ error: 'Order not found for your store.' }, { status: 404 });
    }

    const check = canMerchantTransition(currentOrder.status, body.toStatus, {
      actorRole: ctx.memberRole,
      merchantApproved: ctx.merchant.approval_status === 'approved',
    });
    if (!check.ok) {
      return NextResponse.json({ error: check.reason }, { status: 409 });
    }

    if (body.toStatus === 'REJECTED' && (!body.reason || !body.reason.trim())) {
      return NextResponse.json({ error: 'Please pick a reason before rejecting this order.' }, { status: 400 });
    }

    const metadata: Record<string, unknown> = {};
    if (body.toStatus === 'MERCHANT_ACCEPTED' || body.toStatus === 'accepted') {
      metadata.prep_time_minutes = body.prepTimeMinutes ?? ctx.store?.default_prep_minutes ?? 20;
    }
    if (body.toStatus === 'REJECTED') {
      metadata.reason = body.reason?.trim() || 'Other';
    }

    // ALL writes to orders go ONLY through transition_order using the caller's own session
    const { data: updated, error: transitionError } = await ctx.supabase.rpc('transition_order', {
      p_order_id: id,
      p_to_status: body.toStatus,
      p_metadata: metadata,
    });

    if (transitionError) {
      const status = transitionError.code === '42501' ? 403 : transitionError.code === 'P0002' ? 404 : 409;
      return NextResponse.json(
        { error: transitionError.message || 'This order status could not be updated.' },
        { status }
      );
    }

    return NextResponse.json({ ok: true, order: updated });
  } catch (error) {
    const authRes = roleErrorResponse(error);
    if (authRes) return authRes;
    console.error('Order transition error:', error);
    return NextResponse.json(
      { error: 'Unable to update order right now. Please try again.' },
      { status: 500 }
    );
  }
}
