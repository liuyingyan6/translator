const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

loadEnvFile();

const publicDirectory = path.join(__dirname, "public");
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const maxAudioBytes = 20 * 1024 * 1024;
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function loadEnvFile() {
  const envFile = path.join(__dirname, ".env");
  if (!fs.existsSync(envFile)) return;

  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  }
}

function sendJson(response, statusCode, data) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(data));
}

function readRequestBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;

    request.on("data", (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        reject(Object.assign(new Error("Audio segment exceeds the 20 MB limit."), { statusCode: 413 }));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });

    request.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    request.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

async function transcribeAndTranslate(request, response) {
  if (!process.env.GEMINI_API_KEY) {
    sendJson(response, 503, { error: "Set GEMINI_API_KEY in .env and restart the app." });
    return;
  }

  const contentType = request.headers["content-type"] || "audio/webm";
  if (!contentType.startsWith("audio/wav")) {
    sendJson(response, 415, { error: "Expected a WAV audio segment." });
    return;
  }

  const audio = await readRequestBody(request, maxAudioBytes);
  if (audio.length === 0) {
    sendJson(response, 400, { error: "The audio segment is empty." });
    return;
  }

  const prompt = [
    "Listen to this short audio segment. Transcribe the Korean speech accurately and translate it into natural Simplified Chinese.",
    "Return only a JSON object with string fields transcript and translation.",
    "If there is no intelligible Korean speech, return empty strings for both fields.",
  ].join(" ");
  const geminiResponse = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: "audio/wav",
                data: audio.toString("base64"),
              },
            },
          ],
        }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              transcript: { type: "STRING" },
              translation: { type: "STRING" },
            },
            required: ["transcript", "translation"],
          },
        },
      }),
      signal: AbortSignal.timeout(60000),
    },
  );
  const responseBody = await geminiResponse.text();
  let result;
  try {
    result = JSON.parse(responseBody);
  } catch {
    sendJson(response, 502, { error: "Gemini returned an invalid response." });
    return;
  }
  if (!geminiResponse.ok) {
    sendJson(response, 502, { error: result.error?.message || "Gemini request failed." });
    return;
  }

  const generatedText = result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();
  if (!generatedText) {
    sendJson(response, 502, { error: "Gemini returned no transcription." });
    return;
  }
  let captions;
  try {
    captions = JSON.parse(generatedText);
  } catch (error) {
    sendJson(response, 502, { error: `Gemini returned invalid caption data: ${error.message}` });
    return;
  }

  if (typeof captions.transcript !== "string" || typeof captions.translation !== "string") {
    sendJson(response, 502, { error: "Gemini returned captions in an unexpected format." });
    return;
  }
  sendJson(response, 200, {
    transcript: captions.transcript.trim(),
    translation: captions.translation.trim(),
  });
}

function serveStatic(request, response, pathname) {
  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(requestedPath);
  } catch {
    sendJson(response, 400, { error: "Invalid URL path." });
    return;
  }

  const filePath = path.resolve(publicDirectory, `.${decodedPath}`);
  if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
    sendJson(response, 403, { error: "Forbidden." });
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendJson(response, 404, { error: "Not found." });
      return;
    }
    response.writeHead(200, {
      "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream",
      "Cache-Control": "no-cache",
    });
    response.end(content);
  });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
  if (request.method === "GET" && url.pathname === "/api/config") {
    sendJson(response, 200, { configured: Boolean(process.env.GEMINI_API_KEY) });
    return;
  }
  if (request.method === "POST" && url.pathname === "/api/translate-transcribe") {
    try {
      await transcribeAndTranslate(request, response);
    } catch (error) {
      sendJson(response, error.statusCode || 502, { error: error.message || "Request failed." });
    }
    return;
  }
  if (request.method === "GET" && !url.pathname.startsWith("/api/")) {
    serveStatic(request, response, url.pathname);
    return;
  }
  sendJson(response, 404, { error: "Not found." });
});

server.listen(port, host, () => {
  console.log(`Korean subtitle POC running at http://${host}:${port}`);
});
