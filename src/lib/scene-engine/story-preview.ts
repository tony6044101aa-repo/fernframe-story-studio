import * as THREE from "three";
import { captionAt, CHARACTERS, requiresCredit, shotAt, storyDuration, storyWords, type StoryDocument } from "../story";

// Browser-only: import this module dynamically after a canvas is mounted.
export class StoryPreviewEngine {
  private renderer: THREE.WebGLRenderer | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(21, 9 / 16, 0.1, 300);
  private actors = new THREE.Group();
  private overlay = document.createElement("canvas");
  private output = document.createElement("canvas");
  private limbs: THREE.Mesh[] = [];
  private head: THREE.Mesh | null = null;
  private actorKey = "";
  private colors: Record<string, string> = {};
  private disposed = false;
  constructor(private canvas: HTMLCanvasElement, private story: StoryDocument, width = 540) {
    const ratio = story.format.width / story.format.height;
    canvas.width = width; canvas.height = Math.round(width / ratio);
    this.overlay.width = canvas.width; this.overlay.height = canvas.height;
    this.output.width = canvas.width; this.output.height = canvas.height;
    const css = getComputedStyle(canvas);
    for (const name of ["ink", "skin", "shirt", "pants", "gold", "leaf", "trunk", "paper", "teal", "red", "white", "gray", "storm", "day", "night", "cold", "dusk"]) {
      this.colors[name] = css.getPropertyValue(`--story-${name}`).trim();
    }
    if (story.style === "zelva") this.ctx = canvas.getContext("2d");
    else {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      this.renderer.setSize(canvas.width, canvas.height, false);
      this.renderer.setPixelRatio(1);
      this.camera.aspect = ratio; this.camera.updateProjectionMatrix();
      this.buildScene();
    }
    this.renderAt(0);
  }
  private color(name: string) { return this.colors[name] || this.colors["ink"] || "black"; }
  private mesh(geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: this.color(color) }));
    mesh.position.set(x, y, z); this.scene.add(mesh); return mesh;
  }
  private buildScene() {
    const fern = this.story.style === "fern";
    this.scene.add(new THREE.HemisphereLight(this.color("white"), this.color("teal"), 2.5));
    const sun = new THREE.DirectionalLight(this.color("gold"), 3); sun.position.set(-8, 14, 6); this.scene.add(sun);
    this.mesh(new THREE.BoxGeometry(100, .15, 100), fern ? "white" : "teal", 0, -.12, 0);
    const set = this.story.shots[0]?.set ?? "forest-storm";
    for (let i = 0; i < 85; i++) {
      const x = Math.sin(i * 7.31) * 26; const z = -5 - (i % 17) * 2;
      if (Math.abs(x) < 2.3) continue;
      if (/city|station|port|house/.test(set)) {
        this.mesh(new THREE.BoxGeometry(2, 3 + i % 6, 2), fern ? "gray" : (i % 2 ? "gold" : "teal"), x, (3 + i % 6) / 2, z);
      } else if (!/desert|snow/.test(set)) {
        this.mesh(new THREE.CylinderGeometry(.12, .22, 3, 6), fern ? "gray" : "trunk", x, 1.5, z);
        for (let j = 0; j < 3; j++) this.mesh(new THREE.IcosahedronGeometry(1.5 - j * .22, 1), fern ? "white" : "leaf", x + Math.sin(i + j) * .3, 3 + j, z);
      }
      this.mesh(new THREE.DodecahedronGeometry(.2 + (i % 5) * .08), fern ? "gray" : "gold", x * .7, .2, z + 1);
    }
    this.mesh(new THREE.BoxGeometry(2, .03, 70), fern ? "gray" : "trunk", 0, .01, -25);
    this.mesh(new THREE.BoxGeometry(2.5, 3.5, 2), fern ? "gray" : "gold", 3, 1.75, -7);
    const roof = this.mesh(new THREE.ConeGeometry(2.4, 1.4, 4), fern ? "white" : "red", 3, 4.1, -7); roof.rotation.y = Math.PI / 4;
    this.mesh(new THREE.BoxGeometry(.65, 1.9, .04), "ink", 3, .95, -5.98);
    if (fern) {
      const line = new THREE.CatmullRomCurve3([new THREE.Vector3(-4, .08, 5), new THREE.Vector3(0, .08, 0), new THREE.Vector3(3, .08, -6)]);
      this.mesh(new THREE.TubeGeometry(line, 50, .035, 6, false), "red", 0, 0, 0);
      for (let i = 0; i < 18; i++) {
        this.mesh(new THREE.CylinderGeometry(.12, .16, .55, 6), "white", -5 + (i % 6) * .65, .4, -2 - Math.floor(i / 6) * .7);
        this.mesh(new THREE.SphereGeometry(.14, 8, 6), "white", -5 + (i % 6) * .65, .85, -2 - Math.floor(i / 6) * .7);
      }
    }
    this.scene.add(this.actors);
  }
  private paintLayer(part: string, char: string, face: string) {
    const canvas = document.createElement("canvas"); canvas.width = 370; canvas.height = 800;
    const c = canvas.getContext("2d"); if (!c) return canvas;
    c.lineWidth = 9; c.strokeStyle = this.color("ink"); c.lineJoin = "round";
    const idx = Math.max(0, CHARACTERS.indexOf(char as typeof CHARACTERS[number]));
    const shirt = ["shirt", "gold", "teal", "red"][idx % 4] ?? "shirt";
    const rect = (x: number, y: number, w: number, h: number, color: string) => { c.fillStyle = this.color(color); c.beginPath(); c.roundRect(x, y, w, h, 12); c.fill(); c.stroke(); };
    if (part === "body") { rect(117, 285, 140, 240, shirt); rect(148, 248, 70, 62, "skin"); rect(114, 489, 146, 28, "trunk"); }
    if (part === "legs") { rect(125, 510, 54, 233, "pants"); rect(205, 510, 54, 233, "pants"); rect(105, 728, 78, 37, "ink"); rect(199, 728, 80, 37, "ink"); }
    if (part === "arms") { rect(78, 305, 39, 195, shirt); rect(257, 305, 39, 195, shirt); rect(76, 475, 44, 55, "skin"); rect(255, 475, 44, 55, "skin"); }
    if (part === "face") {
      c.fillStyle = this.color("skin"); c.beginPath(); c.ellipse(185, 190, 76, 87, 0, 0, Math.PI * 2); c.fill(); c.stroke();
      rect(109, 103, 153, 40, char === "doctor" ? "white" : shirt);
      c.fillStyle = this.color("ink");
      for (const x of [158, 215]) { c.beginPath(); c.ellipse(x, 188, 5, face === "blink" ? 2 : 10, 0, 0, Math.PI * 2); c.fill(); }
      c.beginPath(); if (face === "shock") c.ellipse(185, 234, 12, 18, 0, 0, Math.PI * 2); else { c.moveTo(165, 232); c.quadraticCurveTo(184, face === "happy" ? 255 : 231, 205, 232); } c.stroke();
      if (["wizard", "king", "queen", "pirate"].includes(char)) { c.fillStyle = this.color("gold"); c.beginPath(); c.moveTo(105, 110); c.lineTo(185, 25); c.lineTo(265, 110); c.closePath(); c.fill(); c.stroke(); }
    }
    return canvas;
  }
  private syncActor(char: string, face: string) {
    if (this.actorKey === `${char}|${face}`) return;
    this.actorKey = `${char}|${face}`;
    this.actors.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const m = o.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose(); } });
    this.actors.clear(); this.limbs = [];
    for (const [i, part] of ["legs", "body", "arms", "face"].entries()) {
      const texture = new THREE.CanvasTexture(this.paintLayer(part, char, face)); texture.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 3.57), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      mesh.position.set(0, 1.68, i * .015); this.actors.add(mesh);
      if (part === "face") this.head = mesh;
      if (part === "legs" || part === "arms") this.limbs.push(mesh);
    }
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(.7, 24), new THREE.MeshBasicMaterial({ color: this.color("ink"), transparent: true, opacity: .25, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.scale.y = .45; shadow.position.y = .025; this.actors.add(shadow);
  }
  private drawZelva(time: number) {
    const c = this.ctx; if (!c) return;
    const w = this.canvas.width, h = this.canvas.height; const shot = shotAt(this.story, time);
    c.fillStyle = this.color("paper"); c.fillRect(0, 0, w, h);
    c.save(); const zoom = 1 + (time % 4) * .03; c.translate(w / 2, h / 2); c.scale(zoom, zoom); c.translate(-w / 2, -h / 2);
    c.fillStyle = this.color("gold"); c.fillRect(0, 0, w, h * .6);
    c.fillStyle = this.color("teal"); c.beginPath(); c.moveTo(0, h * .6); c.lineTo(w * .2, h * .28); c.lineTo(w * .6, h * .58); c.lineTo(w, h * .22); c.lineTo(w, h); c.lineTo(0, h); c.fill();
    c.strokeStyle = this.color("ink"); c.lineWidth = 4;
    for (let i = 0; i < 30; i++) { const x = (i * 137 % w); const y = h * .34 + (i % 5) * h * .07; c.fillStyle = i % 2 ? this.color("teal") : this.color("trunk"); c.fillRect(x, y, 9, h * .5); c.beginPath(); c.moveTo(x - 32, y + 80); c.lineTo(x, y - 50); c.lineTo(x + 45, y + 80); c.closePath(); c.fill(); c.stroke(); }
    const char = shot?.actors[0]?.char ?? "ranger"; const face = shot?.actors[0]?.face ?? "deadpan";
    for (const part of ["legs", "body", "arms", "face"]) c.drawImage(this.paintLayer(part, char, face), w * .22, h * .23, w * .56, h * .55);
    for (let i = 0; i < 120; i++) { c.globalAlpha = .13; c.beginPath(); const x = (i * 97 % w); const y = (i * 179 % h); c.moveTo(x, y); c.lineTo(x + 22, y - 15); c.stroke(); } c.globalAlpha = 1;
    c.restore();
    const v = c.createRadialGradient(w / 2, h / 2, w * .3, w / 2, h / 2, h * .7); v.addColorStop(0, "transparent"); v.addColorStop(1, this.color("ink")); c.globalAlpha = .45; c.fillStyle = v; c.fillRect(0, 0, w, h); c.globalAlpha = 1;
  }
  private text(time: number) {
    const c = this.overlay.getContext("2d"); if (!c) return;
    const w = this.overlay.width, h = this.overlay.height;
    c.clearRect(0, 0, w, h); c.textAlign = "center"; c.lineJoin = "round";
    const caption = captionAt(this.story, time); c.font = `800 ${Math.round(w * .055)}px system-ui`; c.strokeStyle = this.color("ink"); c.fillStyle = this.color(this.story.style === "zelva" ? "paper" : "white"); c.lineWidth = w * .013;
    const y = h * (this.story.style === "zelva" ? .74 : .70);
    c.strokeText(caption, w * .48, y, w * .82); c.fillText(caption, w * .48, y, w * .82);
    if (time < 2.5) { c.font = `bold ${Math.round(w * .055)}px ${this.story.style === "zelva" ? "Georgia" : "system-ui"}`; c.strokeText(this.story.title.toUpperCase(), w / 2, h * .12, w * .84); c.fillText(this.story.title.toUpperCase(), w / 2, h * .12, w * .84); }
    const tag = shotAt(this.story, time)?.tag;
    if (tag && this.story.style !== "zelva") { c.font = `bold ${Math.round(w * .028)}px system-ui`; c.textAlign = this.story.style === "fern" ? "left" : "center"; c.fillText(tag, this.story.style === "fern" ? w * .04 : w / 2, h * .9, w * .8); }
    if (requiresCredit(this.story)) { c.textAlign = "center"; c.font = `${Math.round(w * .022)}px system-ui`; c.fillText("Skill provided by Warden AI", w / 2, h * .04); }
  }
  renderAt(time: number) {
    if (this.disposed) return;
    if (this.story.style === "zelva") this.drawZelva(time);
    else {
      const shot = shotAt(this.story, time); const words = storyWords(this.story); const start = words[shot?.start_word ?? 0]?.start ?? 0;
      const elapsed = time - start; const actor = shot?.actors[0];
      this.scene.background = new THREE.Color(this.color(this.story.style === "fern" ? "white" : shot?.look ?? "storm"));
      if (this.story.style !== "fern") {
        const blink = Math.floor(time * 30) % 100 < 3;
        this.syncActor(actor?.char ?? "ranger", blink ? "blink" : actor?.face ?? "deadpan");
        this.actors.position.set(...(actor?.pos ?? [0, 0, 0]));
        const walk = actor?.pose.startsWith("walk"); const step = Math.floor(time * 30 / 4) % 2 ? 1 : -1;
        this.actors.rotation.z = walk ? step * .052 : 0; this.actors.position.y += walk ? Math.abs(Math.sin(time * 8)) * .06 : 0;
        for (const limb of this.limbs) limb.rotation.z = walk ? step * .035 : actor?.pose === "point" ? -.035 : 0;
        if (this.head) this.head.scale.setScalar(elapsed < .1 ? 1.04 : 1);
        const whip = Math.max(0, 1 - elapsed / Math.max(.01, (shot?.camera.whip_in_frames ?? 8) / this.story.format.fps));
        const aerial = shot?.camera.beat === "aerial";
        this.camera.position.set(whip * 4 + Math.sin(time * .2) * .25, aerial ? 10 : 3.4, aerial ? 14 : 10 - Math.min(1.5, elapsed * .08));
        this.camera.lookAt(0, aerial ? 0 : 1.7, -1);
        this.actors.rotation.y = this.camera.rotation.y;
      } else { this.camera.position.set(12 + time * .08, 22, 26); this.camera.lookAt(0, 0, -5); }
      this.renderer?.render(this.scene, this.camera);
    }
    this.text(time);
  }
  captureJpeg(time: number, quality = .92) {
    this.renderAt(time); const c = this.output.getContext("2d"); if (!c) throw new Error("Capture unavailable");
    c.drawImage(this.canvas, 0, 0); c.drawImage(this.overlay, 0, 0); return this.output.toDataURL("image/jpeg", quality);
  }
  getOverlay() { return this.overlay; }
  drawComposite(target: HTMLCanvasElement) { const c = target.getContext("2d"); if (!c) return; c.drawImage(this.canvas, 0, 0, target.width, target.height); c.drawImage(this.overlay, 0, 0, target.width, target.height); }
  duration() { return storyDuration(this.story); }
  dispose() { this.disposed = true; this.scene.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); const materials = Array.isArray(o.material) ? o.material : [o.material]; for (const m of materials) { if (m instanceof THREE.MeshBasicMaterial) m.map?.dispose(); m.dispose(); } } }); this.renderer?.dispose(); }
}