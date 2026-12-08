const startButton = document.querySelector("#start-button");
const stopButton = document.querySelector("#stop-button");
const floatButton = document.querySelector("#float-button");
const clearButton = document.querySelector("#clear-button");
const apiKeyInput = document.querySelector("#api-key");
const segmentDurationSelect = document.querySelector("#segment-duration");
const statusLabel = document.querySelector("#status");
const statusDot = document.querySelector("#status-dot");
const captionList = document.querySelector("#caption-list");
const emptyState = document.querySelector("#empty-state");
const geminiUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent";

let capturing = false;
let displayStream;
let audioStream;
let recorder;
let segmentTimer;
let uploadQueue = Promise.resolve();
let floatingWindow;

function setStatus(message, state) {
  statusLabel.textContent = message;
  statusDot.className = `status-dot ${state}`;
}

function addCaption(transcript, translation) {
  emptyState.hidden = true;
  const entry = document.createElement("article");
  entry.className = "caption-entry";

  const language = document.createElement("div");
  language.className = "caption-language";
  language.textContent = "韩语识别";

  const original = document.createElement("div");
  original.className = "caption-original";
  original.textContent = transcript;

  const translated = document.createElement("div");
  translated.className = "caption-translation";
  translated.textContent = translation;

  entry.append(language, original, translated);
  captionList.append(entry);
  while (captionList.querySelectorAll(".caption-entry").length > 30) {
    captionList.querySelector(".caption-entry").remove();
  }
  captionList.scrollTop = captionList.scrollHeight;
  updateFloatingCaptions();
}

async function processAudio(blob) {
  if (blob.size === 0) return;
  try {
    const wavBlob = await convertToWav(blob);
    const audioData = await blobToBase64(wavBlob);
    const response = await fetch(geminiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKeyInput.value.trim(),
      },
      body: JSON.stringify({
        contents: [{
          parts: [
            {
              text: "Listen to this short audio segment. Transcribe the Korean speech accurately and translate it into natural Simplified Chinese. Return only a JSON object with string fields transcript and translation. If there is no intelligible Korean speech, return empty strings for both fields.",
            },
            { inlineData: { mimeType: "audio/wav", data: audioData } },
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
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || `Gemini request failed (${response.status}).`);
    const generatedText = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();
    if (!generatedText) throw new Error("Gemini returned no transcription.");
    const captions = JSON.parse(generatedText);
    if (typeof captions.transcript !== "string" || typeof captions.translation !== "string") {
      throw new Error("Gemini returned captions in an unexpected format.");
    }
    if (captions.transcript && captions.translation) {
      addCaption(captions.transcript.trim(), captions.translation.trim());
    }
    if (capturing) setStatus("正在监听 · 韩语 → 中文", "active");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(reader.error || new Error("无法读取音频片段。"));
    reader.readAsDataURL(blob);
  });
}

async function convertToWav(blob) {
  const context = new AudioContext();
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = new Float32Array(audio.length);
    for (let channel = 0; channel < audio.numberOfChannels; channel += 1) {
      const channelSamples = audio.getChannelData(channel);
      for (let index = 0; index < samples.length; index += 1) {
        samples[index] += channelSamples[index] / audio.numberOfChannels;
      }
    }

    const wavBuffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(wavBuffer);
    const writeString = (offset, value) => {
      for (let index = 0; index < value.length; index += 1) {
        view.setUint8(offset + index, value.charCodeAt(index));
      }
    };
    writeString(0, "RIFF");
    view.setUint32(4, 36 + samples.length * 2, true);
    writeString(8, "WAVE");
    writeString(12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, audio.sampleRate, true);
    view.setUint32(28, audio.sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, "data");
    view.setUint32(40, samples.length * 2, true);
    for (let index = 0; index < samples.length; index += 1) {
      const sample = Math.max(-1, Math.min(1, samples[index]));
      view.setInt16(44 + index * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }
    return new Blob([wavBuffer], { type: "audio/wav" });
  } finally {
    await context.close();
  }
}

function beginSegment() {
  if (!capturing || !audioStream?.active) return;
  try {
    const segmentRecorder = new MediaRecorder(audioStream);
    recorder = segmentRecorder;
    segmentRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) {
        uploadQueue = uploadQueue.then(() => processAudio(event.data));
      }
    });
    segmentRecorder.addEventListener("stop", () => {
      if (recorder !== segmentRecorder) return;
      if (capturing) segmentTimer = setTimeout(beginSegment, 80);
    }, { once: true });
    segmentRecorder.start();
    segmentTimer = setTimeout(() => {
      if (segmentRecorder.state === "recording") segmentRecorder.stop();
    }, Number(segmentDurationSelect.value));
  } catch (error) {
    setStatus(`无法录制音频：${error.message}`, "error");
    stopCapture();
  }
}

async function startCapture() {
  if (!apiKeyInput.value.trim()) {
    setStatus("请先粘贴 Gemini API Key", "error");
    apiKeyInput.focus();
    return;
  }
  startButton.disabled = true;
  setStatus("请在浏览器窗口中选择要分享的标签页", "");
  try {
    displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    const audioTracks = displayStream.getAudioTracks();
    if (!audioTracks.length) {
      throw new Error("没有获取到标签页音频，请重新分享并勾选“分享标签页音频”。");
    }
    audioStream = new MediaStream(audioTracks);
    capturing = true;
    displayStream.getVideoTracks().forEach((track) => {
      track.addEventListener("ended", stopCapture, { once: true });
    });
    audioTracks.forEach((track) => {
      track.addEventListener("ended", stopCapture, { once: true });
    });
    startButton.disabled = true;
    stopButton.disabled = false;
    setStatus("正在监听 · 韩语 → 中文", "active");
    beginSegment();
  } catch (error) {
    capturing = false;
    displayStream?.getTracks().forEach((track) => track.stop());
    audioStream?.getTracks().forEach((track) => track.stop());
    displayStream = undefined;
    audioStream = undefined;
    startButton.disabled = false;
    stopButton.disabled = true;
    setStatus(error.message, "error");
  }
}

function stopCapture() {
  capturing = false;
  clearTimeout(segmentTimer);
  if (recorder?.state === "recording") recorder.stop();
  displayStream?.getTracks().forEach((track) => track.stop());
  audioStream?.getTracks().forEach((track) => track.stop());
  displayStream = undefined;
  audioStream = undefined;
  recorder = undefined;
  apiKeyInput.disabled = false;
  startButton.disabled = !apiKeyInput.value.trim();
  stopButton.disabled = true;
  if (statusDot.classList.contains("active")) setStatus("监听已停止", "ready");
}

function updateFloatingCaptions() {
  if (!floatingWindow || floatingWindow.closed) return;
  const container = floatingWindow.document.querySelector("#float-captions");
  if (!container) return;
  const entries = [...captionList.querySelectorAll(".caption-entry")].slice(-4);
  container.replaceChildren(...entries.map((entry) => {
    const card = floatingWindow.document.createElement("article");
    card.className = "float-caption";
    const original = floatingWindow.document.createElement("div");
    original.className = "float-original";
    original.textContent = entry.querySelector(".caption-original").textContent;
    const translation = floatingWindow.document.createElement("div");
    translation.className = "float-translation";
    translation.textContent = entry.querySelector(".caption-translation").textContent;
    card.append(original, translation);
    return card;
  }));
  container.scrollTop = container.scrollHeight;
}

async function openFloatingWindow() {
  if (!("documentPictureInPicture" in window)) {
    setStatus("当前浏览器不支持字幕浮窗，请使用最新版 Chrome 或 Edge。", "error");
    return;
  }
  if (floatingWindow && !floatingWindow.closed) {
    floatingWindow.focus();
    return;
  }
  try {
    floatingWindow = await window.documentPictureInPicture.requestWindow({ width: 430, height: 230 });
    floatingWindow.document.body.innerHTML = `
      <header class="float-header"><span class="float-dot"></span><span>韩语 → 中文</span></header>
      <main class="float-captions" id="float-captions"><p class="float-empty">等待字幕…</p></main>
    `;
    const style = floatingWindow.document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; }
      body { margin: 0; padding: 13px 16px 10px; background: rgba(12, 16, 29, .94); color: #f4f5ff; font: 14px/1.5 system-ui, sans-serif; }
      .float-header { display: flex; align-items: center; gap: 8px; padding-bottom: 9px; color: #dadcf0; font-size: 11px; font-weight: 650; }
      .float-dot { width: 7px; height: 7px; border-radius: 50%; background: #8279ff; }
      .float-captions { overflow: auto; max-height: 176px; }
      .float-caption { padding: 8px 0; border-top: 1px solid rgba(255,255,255,.1); }
      .float-original { color: #a7aec4; font-size: 11px; }
      .float-translation { margin-top: 3px; color: #fff; font-size: 17px; font-weight: 550; }
      .float-empty { color: #8a91a8; font-size: 12px; }
    `;
    floatingWindow.document.head.append(style);
    floatingWindow.addEventListener("pagehide", () => {
      floatingWindow = undefined;
      floatButton.textContent = "打开字幕浮窗";
    }, { once: true });
    floatButton.textContent = "浮窗已打开";
    updateFloatingCaptions();
  } catch (error) {
    setStatus(`无法打开字幕浮窗：${error.message}`, "error");
  }
}

startButton.addEventListener("click", startCapture);
stopButton.addEventListener("click", stopCapture);
floatButton.addEventListener("click", openFloatingWindow);
apiKeyInput.addEventListener("input", () => {
  if (!capturing) startButton.disabled = !apiKeyInput.value.trim();
  if (!capturing) {
    setStatus(apiKeyInput.value.trim() ? "API Key 已填写" : "请粘贴 Gemini API Key", apiKeyInput.value.trim() ? "ready" : "");
  }
});
segmentDurationSelect.addEventListener("change", () => {
  if (!capturing) return;
  const durationSeconds = Number(segmentDurationSelect.value) / 1000;
  setStatus(`实时度设为 ${durationSeconds} 秒，下一段生效`, "active");
});
clearButton.addEventListener("click", () => {
  captionList.replaceChildren(emptyState);
  emptyState.hidden = false;
  updateFloatingCaptions();
});
