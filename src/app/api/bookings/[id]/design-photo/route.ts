import { get } from "@vercel/blob";
import { auth } from "@/auth";
import { canAccessStaff } from "@/lib/auth-roles";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) return new Response(null, { status: 401, headers });
  if (!canAccessStaff(session.user.role)) {
    return new Response(null, { status: 403, headers });
  }
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || id > 2_147_483_647) {
    return new Response(null, { status: 400, headers });
  }
  const token = process.env.CUSTOMER_PHOTOS_BLOB_READ_WRITE_TOKEN;
  if (!token) return new Response(null, { status: 503, headers });

  try {
    const booking = await prisma.booking.findUnique({
      where: { id },
      select: { designPhotoPath: true },
    });
    if (!booking?.designPhotoPath)
      return new Response(null, { status: 404, headers });
    const photo = await get(booking.designPhotoPath, {
      access: "private",
      token,
    });
    if (!photo) return new Response(null, { status: 404, headers });
    if (photo.statusCode !== 200 || !imageTypes.has(photo.blob.contentType)) {
      return new Response(null, { status: 502, headers });
    }

    return new Response(photo.stream, {
      headers: { ...headers, "Content-Type": photo.blob.contentType },
    });
  } catch {
    console.error("Could not load a private booking design photo.");
    return new Response(null, { status: 500, headers });
  }
}
