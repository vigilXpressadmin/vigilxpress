Deno.serve(async (req) => {
  return new Response(JSON.stringify({
    error: 'Payment allocation is now recorded by the delivery PIN verification workflow.',
  }), { status: 410, headers: { 'Content-Type': 'application/json' } });
});
