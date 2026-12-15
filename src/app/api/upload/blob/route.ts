import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { isBlobEnabled } from "@/lib/storage";

export async function GET() {
  return NextResponse.json({ blobEnabled: isBlobEnabled() });
}

export async function POST(request: Request) {
  if (!isBlobEnabled()) {
    return NextResponse.json({ error: "Blob storage not configured" }, { status: 400 });
  }
  const body = (await request.json()) as HandleUploadBody;
  try {
    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async () => ({
        allowedContentTypes: [
          "application/pdf",
          "image/png",
          "image/jpeg",
          "image/webp",
          "image/heic",
          "image/heif",
          "text/plain",
          "text/markdown",
        ],
        maximumSizeInBytes: 30 * 1024 * 1024,
        addRandomSuffix: true,
      }),
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(jsonResponse);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
