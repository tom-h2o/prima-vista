import { whoAmI } from "@/lib/server/access";

export const dynamic = "force-dynamic";

export const GET = (request: Request) => whoAmI(request);
