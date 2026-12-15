import { get, put, del } from "@vercel/blob";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireStaff as check } from "./center";
import { getBookingDesignPhotoType } from "@/lib/booking/design-photo";
function credential() {
  const token =
    process.env.STAFF_FILES_BLOB_READ_WRITE_TOKEN ||
    process.env.CUSTOMER_PHOTOS_BLOB_READ_WRITE_TOKEN;
  check(token, "El almacenamiento privado no está configurado.");
  return token;
}
export async function saveFile(
  file: File,
  data: {
    kind: string;
    employeeId: number;
    label: string;
    expires: Date | null;
  },
  actor: string,
) {
  const token = credential();
  let bytes: Buffer = Buffer.from(await file.arrayBuffer());
  const pdf = bytes.subarray(0, 5).toString() === "%PDF-";
  if (pdf) {
    check(
      data.kind !== "Foto" && bytes.subarray(-1024).includes("%%EOF"),
      "PDF inválido o foto incompatible.",
    );
  } else {
    check(getBookingDesignPhotoType(bytes), "Usa JPG, PNG, WebP o PDF.");
    const photo = data.kind === "Foto";
    bytes = await sharp(bytes, { limitInputPixels: 36000000 })
      .rotate()
      .resize({
        width: photo ? 512 : 2560,
        height: photo ? 512 : 2560,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90 })
      .toBuffer();
  }
  const mime = pdf ? "application/pdf" : "image/webp";
  const path =
    "staff-private/" +
    data.employeeId +
    "/" +
    randomUUID() +
    (pdf ? ".pdf" : ".webp");
  await put(path, bytes, {
    access: "private",
    token,
    contentType: mime,
    addRandomSuffix: false,
  });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(73421,${data.employeeId}::int)::text`;
      if (data.kind === "Foto")
        await tx.staffFile.updateMany({
          where: { employeeId: data.employeeId, kind: "Foto", archived: false },
          data: { archived: true },
        });
      await tx.staffFile.create({ data: { ...data, path, mime } });
      await tx.staffEvent.create({
        data: {
          employeeId: data.employeeId,
          actor,
          action: "Archivo agregado · " + data.kind,
        },
      });
    });
  } catch (error) {
    if (!(await prisma.staffFile.findUnique({ where: { path } })))
      await del(path, { token });
    throw error;
  }
}
export async function readFile(doc: {
  path: string;
  mime: string;
  kind: string;
  employeeId: number;
}) {
  check(doc.path.startsWith("staff-private/" + doc.employeeId + "/"));
  const blob = await get(doc.path, { access: "private", token: credential() });
  check(blob?.statusCode === 200);
  return new Response(blob.stream, {
    headers: {
      "Content-Type": doc.mime,
      "Content-Disposition":
        doc.kind === "Foto"
          ? "inline"
          : 'attachment; filename="documento.' +
            (doc.mime === "application/pdf" ? "pdf" : "webp") +
            '"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}
