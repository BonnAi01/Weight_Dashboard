// Runs before every request. The app has no login yet, so it only answers on this PC's own address.
// This also stops an outside website from reaching it through the browser.
// Replace this with a real login before the app is opened to the team.
import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const host = request.headers.get('host') ?? '';
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return new NextResponse('Forbidden', { status: 403 });
  return NextResponse.next();
}
