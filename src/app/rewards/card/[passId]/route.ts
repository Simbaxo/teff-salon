export function GET(): Response {
  return new Response(null, {
    status: 307,
    headers: {
      Location: "/rewards",
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
