// Sends a result as JSON, or a readable error if it failed.
export async function respond<T>(name: string, work: () => Promise<T>): Promise<Response> {
  try {
    return Response.json(await work(), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`${new Date().toLocaleString()} ${name}: ${message}`);
    return Response.json({ error: message }, { status: 500 });
  }
}
