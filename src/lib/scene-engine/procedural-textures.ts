import * as THREE from "three";

function mulberry32(seed: number) {
  let a = seed;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvasTexture(
  canvas: HTMLCanvasElement,
  srgb: boolean,
  rx = 1,
  ry = 1,
  anisotropy = 4,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = anisotropy;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createRadialGlowTexture(stops: [number, string][], size = 256): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createSmokeTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  const rand = mulberry32(77);
  for (let i = 0; i < 65; i++) {
    const x = size * 0.5 + (rand() - 0.5) * size * 0.45;
    const y = size * 0.5 + (rand() - 0.5) * size * 0.45;
    const r = size * (0.08 + rand() * 0.22);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,0.09)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
  }
  const mask = g.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.5);
  mask.addColorStop(0, "rgba(0,0,0,0)");
  mask.addColorStop(1, "rgba(0,0,0,1)");
  g.globalCompositeOperation = "destination-out";
  g.fillStyle = mask;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createRoadTextures(anisotropy: number, repeatY: number) {
  const W = 512;
  const H = 1024;
  const rand = mulberry32(19);

  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = W;
  albedoCanvas.height = H;
  const ctx = albedoCanvas.getContext("2d")!;

  // Base dark weathered asphalt
  ctx.fillStyle = "#2b2d31";
  ctx.fillRect(0, 0, W, H);

  // Subtle grain & aggregate
  for (let i = 0; i < 24000; i++) {
    const x = Math.floor(rand() * W);
    const y = Math.floor(rand() * H);
    const v = 30 + Math.floor(rand() * 38);
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Worn tyre tracks + darker oily lane centres
  for (const laneFrac of [0.26, 0.74]) {
    const lx = laneFrac * W;
    const oil = ctx.createLinearGradient(lx - 45, 0, lx + 45, 0);
    oil.addColorStop(0, "rgba(18,20,24,0)");
    oil.addColorStop(0.5, "rgba(14,16,20,0.42)");
    oil.addColorStop(1, "rgba(18,20,24,0)");
    ctx.fillStyle = oil;
    ctx.fillRect(lx - 45, 0, 90, H);

    for (const off of [-52, 52]) {
      const track = ctx.createLinearGradient(lx + off - 24, 0, lx + off + 24, 0);
      track.addColorStop(0, "rgba(80,84,92,0)");
      track.addColorStop(0.5, "rgba(74,78,86,0.22)");
      track.addColorStop(1, "rgba(80,84,92,0)");
      ctx.fillStyle = track;
      ctx.fillRect(lx + off - 24, 0, 48, H);
    }
  }

  // Asphalt patches
  for (let i = 0; i < 6; i++) {
    const px = 40 + rand() * (W - 140);
    const py = rand() * (H - 160);
    ctx.fillStyle = "rgba(22,24,28,0.45)";
    ctx.fillRect(px, py, 50 + rand() * 80, 60 + rand() * 120);
  }

  // Cracks
  ctx.strokeStyle = "rgba(10,12,15,0.75)";
  ctx.lineWidth = 1.5;
  for (let c = 0; c < 18; c++) {
    let cx = rand() * W;
    let cy = rand() * H;
    let ang = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 32; s++) {
      ang += (rand() - 0.5) * 0.45;
      cx += Math.cos(ang) * 7;
      cy += Math.sin(ang) * 7;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Faded dashed yellow centre line & white edge lines
  ctx.fillStyle = "rgba(176, 144, 52, 0.72)";
  for (let y = 0; y < H; y += 512) {
    ctx.fillRect(W / 2 - 4, y + 40, 8, 130);
  }
  ctx.fillStyle = "rgba(176, 178, 170, 0.55)";
  ctx.fillRect(24, 0, 7, H);
  ctx.fillRect(W - 31, 0, 7, H);

  // Roughness map (damp patches & oil sheen)
  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = 256;
  roughCanvas.height = 512;
  const rctx = roughCanvas.getContext("2d")!;
  rctx.fillStyle = "#c8c8c8";
  rctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 18; i++) {
    const x = rand() * 256;
    const y = rand() * 512;
    const rad = 30 + rand() * 75;
    const gr = rctx.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, "rgba(85,85,85,0.55)");
    gr.addColorStop(1, "rgba(200,200,200,0)");
    rctx.fillStyle = gr;
    rctx.fillRect(0, 0, 256, 512);
  }

  return {
    albedo: makeCanvasTexture(albedoCanvas, true, 1, repeatY, anisotropy),
    roughness: makeCanvasTexture(roughCanvas, false, 1, repeatY, anisotropy),
  };
}

export function createGroundTexture(anisotropy: number) {
  const size = 512;
  const rand = mulberry32(71);
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d")!;
  g.fillStyle = "#1c2014";
  g.fillRect(0, 0, size, size);

  for (let i = 0; i < 16000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const pick = rand();
    g.fillStyle =
      pick < 0.45 ? "rgba(44,36,24,0.45)" : pick < 0.8 ? "rgba(24,35,16,0.5)" : "rgba(72,64,34,0.3)";
    g.fillRect(x, y, 3, 3);
  }
  return makeCanvasTexture(c, true, 260, 150, anisotropy);
}

export function createGravelTextures(anisotropy: number, repeatY: number) {
  const rand = mulberry32(91);
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3a3630";
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 38 + Math.floor(rand() * 68);
    g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
    g.fillRect(rand() * 256, rand() * 512, 2 + rand() * 2, 2 + rand() * 2);
  }

  const ac = document.createElement("canvas");
  ac.width = 128;
  ac.height = 512;
  const ag = ac.getContext("2d")!;
  const ar = mulberry32(5);
  for (let y = 0; y < 512; y++) {
    const edge = 0.62 + 0.09 * Math.sin(y * 0.1) + (ar() - 0.5) * 0.25 + 0.12 * Math.sin(y * 0.026 + 1);
    for (let x = 0; x < 128; x++) {
      const u = x / 127;
      const a = u < edge ? 255 : ar() < 0.15 * (1 - (u - edge) * 3) ? 255 : 0;
      ag.fillStyle = `rgb(${a},${a},${a})`;
      ag.fillRect(x, y, 1, 1);
    }
  }

  return {
    albedo: makeCanvasTexture(c, true, 1, repeatY, anisotropy),
    alpha: makeCanvasTexture(ac, false, 1, repeatY / 3, anisotropy),
  };
}