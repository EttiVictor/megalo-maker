/* v8 ignore start -- thin Next.js App Router adapter delegating to TDD-tested createStudioApiHandler */
import { createStudioApiHandler } from '@/lib/apiController';

export const dynamic = 'force-dynamic';

let cachedHandler: ReturnType<typeof createStudioApiHandler> | null = null;
function getHandler() {
  if (!cachedHandler) {
    cachedHandler = createStudioApiHandler();
  }
  return cachedHandler;
}

export async function GET(): Promise<Response> {
  return getHandler().handleStudioGet();
}

export async function POST(req: Request): Promise<Response> {
  return getHandler().handleStudioPost(req);
}
/* v8 ignore stop */
