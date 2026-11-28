import { dealRows } from '@/lib/deal-rows';
import { dealBoard } from '@/lib/price-trend';
import { norm, today } from '@/lib/text';

export const dynamic = 'force-dynamic';

export function GET(request: Request): Response {
  return Response.json(dealBoard(dealRows(), new URL(request.url).searchParams, today(), norm));
}
