import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import type { AssetSlot, AssetSlotKey, SceneSettings, ShotSpec } from "../documentary-types";
import { buildTypedTitleLines } from "../srt-beats";
import {
  createGroundTexture,
  createGravelTextures,
  createRadialGlowTexture,
  createRoadTextures,
  createSmokeTexture,
} from "./procedural-textures";

const ROAD = { half: 3.8, x0: -260, x1: 620, y: 0.02 };
const MOON_DIR = new THREE.Vector3(0.8, 0.27, -0.54).normalize();

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const t = clamp01(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const vlerp = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t);

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function groundH(x: number, z: number): number {
  const k = smooth((Math.abs(z) - 9) / 30);
  return (
    k *
      (0.9 * Math.sin(x * 0.031 + z * 0.017) +
        0.6 * Math.sin(x * 0.011 - z * 0.043 + 1.7) +
        0.4 * Math.sin(z * 0.09 + 0.3)) *
      1.4 -
    0.03
  );
}

interface HeroHandle {
  root: THREE.Group;
  lbox: THREE.Box3;
  pt: (fx: number, fy: number, fz: number) => THREE.Vector3;
  center: () => THREE.Vector3;
}

const SKY_FRAG = `
uniform vec3 moonDir, horizon, zenith;
varying vec3 vDir;
float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
void main(){
  vec3 d = normalize(vDir); float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(horizon, zenith, pow(h, 0.5));
  float md = max(dot(d, moonDir), 0.0);
  col += vec3(0.30, 0.36, 0.50) * (pow(md, 12.0) * 0.012 + pow(md, 90.0) * 0.055 + pow(md, 1400.0) * 0.65);
  float disc = smoothstep(0.99982, 0.99987, md);
  float m = hash(floor(d * 900.0)) * 0.12 + hash(floor(d * 300.0)) * 0.10;
  col = mix(col, vec3(2.2, 2.15, 2.0) * (0.82 + m), disc);
  vec3 sp = floor(d * 650.0); float s = hash(sp);
  float star = step(0.9982, s) * smoothstep(0.10, 0.45, d.y) * (1.0 - disc);
  col += vec3(0.55, 0.62, 0.80) * star * (0.2 + 0.8 * hash(sp + 7.3)) * 0.24;
  gl_FragColor = vec4(col, 1.0);
}`;

const QUAD_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export interface EngineRenderParams {
  shots: ShotSpec[];
  scene: SceneSettings;
  assets: Record<AssetSlotKey, AssetSlot>;
}

export class Documentary3DEngine {
  private readonly rw: number;
  private readonly rh: number;
  private readonly ow: number;
  private readonly oh: number;
  private readonly bar: number;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly moonLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly roadGroup: THREE.Group;
  private readonly rtScene: THREE.WebGLRenderTarget;
  private readonly rtA: THREE.WebGLRenderTarget;
  private readonly rtLDR: THREE.WebGLRenderTarget;
  private readonly bloom: UnrealBloomPass;
  private readonly dofMat: THREE.ShaderMaterial;
  private readonly dofQuad: FullScreenQuad;
  private readonly finalMat: THREE.ShaderMaterial;
  private readonly finalQuad: FullScreenQuad;
  private readonly aaMat: THREE.ShaderMaterial;
  private readonly aaQuad: FullScreenQuad;

  private readonly uTime = { value: 0 };
  private readonly outCanvas: HTMLCanvasElement;
  private readonly outCtx: CanvasRenderingContext2D;
  private readonly loader = new GLTFLoader();

  private readonly dynamicGroup = new THREE.Group();
  private readonly vegGroup = new THREE.Group();
  private vehicleHero: HeroHandle | null = null;
  private personHero: HeroHandle | null = null;
  private headPos = V(1.3, 1.66, 4.98);

  private headlightSpots: THREE.SpotLight[] = [];
  private headlightBounce: THREE.PointLight | null = null;
  private headlightGlows: THREE.Sprite[] = [];
  private headlightHalos: THREE.Sprite[] = [];
  private beamMat: THREE.ShaderMaterial | null = null;
  private smokeSprites: THREE.Sprite[] = [];
  private exhaustPos = V(-2.1, 0.22, 2.8);
  private distantLights: THREE.Sprite[] = [];

  private readonly glowTex: THREE.CanvasTexture;
  private readonly haloTex: THREE.CanvasTexture;
  private readonly smokeTex: THREE.CanvasTexture;

  private params: EngineRenderParams;
  private frameNo = 0;
  private disposed = false;
  private loadedUrls: Record<AssetSlotKey, string> = { vehicle: "", person: "", grass: "", trees: "" };

  constructor(outputCanvas: HTMLCanvasElement, initialParams: EngineRenderParams, ow = 1280, oh = 720) {
    this.params = initialParams;
    this.ow = ow;
    this.oh = oh;
    this.rw = ow;
    this.rh = Math.round(ow / 2.39);
    this.bar = Math.round((oh - this.rh) / 2);

    this.outCanvas = outputCanvas;
    this.outCanvas.width = ow;
    this.outCanvas.height = oh;
    this.outCtx = outputCanvas.getContext("2d")!;

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.rw, this.rh);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.scene = new THREE.Scene();
    const fogColor = new THREE.Color(initialParams.scene.fogHex);
    this.scene.fog = new THREE.FogExp2(fogColor, initialParams.scene.fogDensity);

    this.camera = new THREE.PerspectiveCamera(40, this.rw / this.rh, 0.1, 2000);
    this.camera.filmGauge = 36;

    // Sky dome + PMREM environment
    this.skyMat = this.makeSkyMaterial(fogColor);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1100, 36, 20), this.skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(80, 24, 14), this.makeSkyMaterial(fogColor)));
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    pmrem.dispose();

    // Moon & Hemisphere lighting
    this.hemiLight = new THREE.HemisphereLight(0x5068a0, 0x14110c, initialParams.scene.ambientIntensity ?? 0.72);
    this.scene.add(this.hemiLight);
    const moon = new THREE.DirectionalLight(initialParams.scene.moonColorHex ?? 0xa9bfff, initialParams.scene.moonIntensity ?? 1.18);
    this.moonLight = moon;
    moon.position.copy(MOON_DIR).multiplyScalar(80).add(V(0, 0, 3));
    moon.target.position.set(0, 0, 3);
    moon.castShadow = true;
    moon.shadow.mapSize.set(1024, 1024);
    Object.assign(moon.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 10, far: 160 });
    moon.shadow.bias = -0.0004;
    moon.shadow.normalBias = 0.04;
    this.scene.add(moon, moon.target);

    // Glow & smoke sprite textures
    this.glowTex = createRadialGlowTexture([
      [0, "rgba(255,255,255,1)"],
      [0.08, "rgba(255,255,255,0.85)"],
      [0.25, "rgba(255,255,255,0.25)"],
      [0.55, "rgba(255,255,255,0.05)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    this.haloTex = createRadialGlowTexture([
      [0, "rgba(255,255,255,0.6)"],
      [0.3, "rgba(255,255,255,0.18)"],
      [0.7, "rgba(255,255,255,0.03)"],
      [1, "rgba(255,255,255,0)"],
    ]);
    this.smokeTex = createSmokeTexture(128);

    this.roadGroup = new THREE.Group();
    this.scene.add(this.roadGroup);
    this.buildTerrainAndRoad(aniso);
    this.scene.add(this.dynamicGroup);
    this.scene.add(this.vegGroup);

    // Post-processing targets & shaders
    this.rtScene = new THREE.WebGLRenderTarget(this.rw, this.rh, { type: THREE.HalfFloatType });
    this.rtScene.depthTexture = new THREE.DepthTexture(this.rw, this.rh);
    this.rtScene.depthTexture.type = THREE.FloatType;
    this.rtA = new THREE.WebGLRenderTarget(this.rw, this.rh, { type: THREE.HalfFloatType });
    this.rtLDR = new THREE.WebGLRenderTarget(this.rw, this.rh, { type: THREE.UnsignedByteType });
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(this.rw, this.rh),
      initialParams.scene.bloomStrength,
      0.6,
      1.05,
    );

    this.dofMat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        near: { value: 0.1 },
        far: { value: 2000 },
        focus: { value: 3.5 },
        K: { value: 0 },
        maxCoc: { value: 11 },
        res: { value: new THREE.Vector2(this.rw, this.rh) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `uniform sampler2D tColor, tDepth; uniform float near, far, focus, K, maxCoc; uniform vec2 res; varying vec2 vUv;
        float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
        float coc(float D){ return clamp(K * abs(D - focus) / D, 0.0, maxCoc); }
        void main(){
          vec3 c = texture2D(tColor, vUv).rgb; float cd = lin(texture2D(tDepth, vUv).r); float cs = coc(cd);
          vec3 col = c; float tot = 1.0, radius = 1.0, ang = 0.0;
          for (int i = 0; i < 42; i++){
            if (radius >= maxCoc) break;
            vec2 tc = vUv + vec2(cos(ang), sin(ang)) * radius / res;
            vec3 sc = texture2D(tColor, tc).rgb; float sd = lin(texture2D(tDepth, tc).r); float ss = coc(sd);
            if (sd > cd) ss = clamp(ss, 0.0, cs * 2.0);
            float m = smoothstep(radius - 0.5, radius + 0.5, ss);
            col += mix(col / tot, sc, m); tot += 1.0; radius += 2.6 / radius; ang += 2.39996323;
          }
          gl_FragColor = vec4(col / tot, 1.0);
        }`,
    });
    this.dofQuad = new FullScreenQuad(this.dofMat);

    this.finalMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        exposure: { value: 1.1 },
        fade: { value: 1 },
        vig: { value: initialParams.scene.vignette },
        res: { value: new THREE.Vector2(this.rw, this.rh) },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `uniform sampler2D tDiffuse; uniform float exposure, fade, vig; uniform vec2 res; varying vec2 vUv;
        vec3 RRT(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
        vec3 aces(vec3 c){
          const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
          const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
          c *= exposure / 0.6; c = I * c; c = RRT(c); c = O * c; return clamp(c, 0.0, 1.0);
        }
        vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
        void main(){
          vec3 c = toSRGB(aces(texture2D(tDiffuse, vUv).rgb)); float l = dot(c, vec3(0.299, 0.587, 0.114));
          c += vec3(-0.004, 0.010, 0.022) * pow(1.0 - l, 3.0);
          c *= mix(vec3(1.0), vec3(1.05, 1.0, 0.92), smoothstep(0.35, 0.9, l));
          c = mix(vec3(l), c, 0.92);
          vec2 q = vUv - 0.5; q.x *= res.x / res.y; c *= 1.0 - vig * smoothstep(0.35, 1.15, length(q));
          gl_FragColor = vec4(clamp(c, 0.0, 1.0) * fade, 1.0);
        }`,
    });
    this.finalQuad = new FullScreenQuad(this.finalMat);

    this.aaMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        res: { value: new THREE.Vector2(this.rw, this.rh) },
        seed: { value: 0 },
        grain: { value: initialParams.scene.grain },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 res; uniform float seed, grain; varying vec2 vUv;
        float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
        float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec2 px = 1.0 / res; vec3 c = texture2D(tDiffuse, vUv).rgb;
          vec3 blur = 0.25 * (texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb + texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb +
            texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb + texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb);
          c = mix(c, blur, 0.14);
          float l = luma(c);
          float g = hash(vUv * res + seed * 17.13) + hash(vUv * res * 0.5 + seed * 3.7) - 1.0;
          c += g * grain * (0.35 + 0.65 * (1.0 - l));
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`,
    });
    this.aaQuad = new FullScreenQuad(this.aaMat);

    this.buildProceduralVegetation(initialParams.scene.seed);
    void this.syncCastAssets(initialParams.assets, true);
  }

  private makeSkyMaterial(fogColor: THREE.Color) {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        moonDir: { value: MOON_DIR },
        horizon: { value: fogColor.clone() },
        zenith: { value: new THREE.Color(initialParams.scene.zenithHex ?? 0x03060d) },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }`,
      fragmentShader: SKY_FRAG,
    });
  }

  private buildTerrainAndRoad(aniso: number) {
    const gGeo = new THREE.PlaneGeometry(1400, 900, 120, 80);
    gGeo.rotateX(-Math.PI / 2);
    const pos = gGeo.attributes["position"]!;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, groundH(pos.getX(i), pos.getZ(i)));
    }
    gGeo.computeVertexNormals();
    const ground = new THREE.Mesh(
      gGeo,
      new THREE.MeshLambertMaterial({ map: createGroundTexture(aniso) }),
    );
    ground.receiveShadow = true;
    this.scene.add(ground);

    const len = ROAD.x1 - ROAD.x0;
    const cx = (ROAD.x0 + ROAD.x1) / 2;
    const roadTex = createRoadTextures(aniso, len / 24);
    const rGeo = new THREE.PlaneGeometry(ROAD.half * 2, len);
    rGeo.rotateX(-Math.PI / 2);
    rGeo.rotateY(Math.PI / 2);
    const road = new THREE.Mesh(
      rGeo,
      new THREE.MeshStandardMaterial({
        map: roadTex.albedo,
        roughnessMap: roadTex.roughness,
        roughness: 0.92,
        metalness: 0.04,
      }),
    );
    road.position.set(cx, ROAD.y, 0);
    road.receiveShadow = true;
    road.name = "road-surface";
    this.roadGroup.add(road);

    const gravel = createGravelTextures(aniso, len / 6);
    for (const side of [1, -1]) {
      const sg = new THREE.PlaneGeometry(2.4, len);
      sg.rotateX(-Math.PI / 2);
      sg.rotateY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const sh = new THREE.Mesh(
        sg,
        new THREE.MeshStandardMaterial({
          map: gravel.albedo,
          alphaMap: gravel.alpha,
          alphaTest: 0.5,
          roughness: 0.95,
          metalness: 0,
        }),
      );
      sh.position.set(cx, ROAD.y - 0.008, side * (ROAD.half + 1.15));
      sh.receiveShadow = true;
      sh.name = "road-shoulder";
      this.roadGroup.add(sh);
    }
    this.roadGroup.visible = this.params.scene.roadVisible !== false;
  }

  private buildProceduralVegetation(seed: number) {
    this.vegGroup.clear();
    const rand = mulberry32(seed);
    const R = (a: number, b: number) => a + (b - a) * rand();
    const density = Math.max(0.2, Math.min(2, this.params.scene.vegetationDensity ?? 1));
    const vegColor = new THREE.Color(this.params.scene.vegetationColorHex ?? "#141d18");

    // Roadside wild grass blades (instanced)
    const bladeGeo = new THREE.ConeGeometry(0.08, 0.72, 4, 1);
    bladeGeo.translate(0, 0.36, 0);
    const grassMat = new THREE.MeshLambertMaterial({ color: vegColor.clone().multiplyScalar(1.9).getHex(), side: THREE.DoubleSide });
    grassMat.onBeforeCompile = (sh) => {
      sh.uniforms["uTime"] = this.uTime;
      sh.vertexShader =
        "uniform float uTime;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          float hh = clamp(position.y, 0.0, 1.0);
          float ph = ip.x * 0.37 + ip.z * 0.23;
          transformed.x += (sin(uTime * 1.2 + ph) * 0.06 + sin(uTime * 2.4 + ph * 1.5) * 0.025) * hh * hh;`,
        );
    };

    const grassCount = Math.floor(900 * density);
    const grassMesh = new THREE.InstancedMesh(bladeGeo, grassMat, grassCount);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let i = 0; i < grassCount; i++) {
      const side = rand() < 0.5 ? -1 : 1;
      const x = R(-75, 115);
      const z = side * R(5.2, 26);
      if (Math.hypot(x - 1.3, z - 4.98) < 0.9) continue;
      const s = R(0.65, 1.35);
      dummy.position.set(x, Math.max(groundH(x, z), -0.02), z);
      dummy.rotation.set(R(-0.15, 0.15), R(0, Math.PI * 2), R(-0.15, 0.15));
      dummy.scale.set(s * R(0.9, 1.4), s, s * R(0.9, 1.4));
      dummy.updateMatrix();
      grassMesh.setMatrixAt(idx++, dummy.matrix);
    }
    grassMesh.count = idx;
    grassMesh.receiveShadow = true;
    this.vegGroup.add(grassMesh);

    // Night pine silhouettes respecting moon azimuth
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 3.2, 6);
    trunkGeo.translate(0, 1.6, 0);
    const crownGeo = new THREE.ConeGeometry(2.5, 10.5, 7);
    crownGeo.translate(0, 7.2, 0);
    const trunkMat = new THREE.MeshLambertMaterial({ color: 0x1b1612 });
    const crownMat = new THREE.MeshLambertMaterial({ color: vegColor.getHex() });

    const moonAz = Math.atan2(MOON_DIR.z, MOON_DIR.x);
    const treePositions: { x: number; y: number; z: number; s: number; ry: number }[] = [];
    for (let i = 0; i < Math.floor(180 * density); i++) {
      const side = rand() < 0.5 ? -1 : 1;
      const x = R(-120, 180);
      const z = side * R(11.5, 65);
      if (x > -46 && x < -12 && z > 6 && z < 28) continue;
      const a = Math.atan2(z - 12, x + 25);
      let d = Math.abs(a - moonAz);
      d = Math.min(d, Math.PI * 2 - d);
      if (d < 0.14) continue;
      treePositions.push({ x, y: groundH(x, z) - 0.15, z, s: R(0.85, 1.55), ry: R(0, Math.PI * 2) });
    }

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treePositions.length);
    treePositions.forEach((tp, i) => {
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, tp.ry, 0);
      dummy.scale.set(tp.s, tp.s * 1.05, tp.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      crowns.setMatrixAt(i, dummy.matrix);
    });
    this.vegGroup.add(trunks, crowns);
  }

  private buildPlaceholderVehicle(): THREE.Group {
    const g = new THREE.Group();
    const paintMat = new THREE.MeshStandardMaterial({ color: 0x263b52, roughness: 0.34, metalness: 0.45 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0b131d, roughness: 0.12, metalness: 0.7 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0x8c96a4, roughness: 0.22, metalness: 0.85 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.85 });

    const body = new THREE.Mesh(new THREE.BoxGeometry(4.35, 0.64, 1.74), paintMat);
    body.position.y = 0.62;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.56, 1.52), paintMat);
    cabin.position.set(-0.22, 1.18, 0);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.46, 1.46), glassMat);
    windshield.position.set(-0.22, 1.18, 0);
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 1.82), chromeMat);
    frontBumper.position.set(2.2, 0.42, 0);
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 1.82), chromeMat);
    rearBumper.position.set(-2.2, 0.42, 0);
    // White folded note under windshield wiper (classic Fern detail)
    const note = new THREE.Mesh(
      new THREE.PlaneGeometry(0.18, 0.12),
      new THREE.MeshStandardMaterial({ color: 0xeae2cf, roughness: 0.9, side: THREE.DoubleSide }),
    );
    note.position.set(0.92, 0.98, 0.36);
    note.rotation.set(-0.6, 0.15, 0.08);

    g.add(body, cabin, windshield, frontBumper, rearBumper, note);
    const wheelCoords: [number, number][] = [
      [1.34, 0.82],
      [1.34, -0.82],
      [-1.34, 0.82],
      [-1.34, -0.82],
    ];
    for (const [wx, wz] of wheelCoords) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 16), tireMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.32, wz);
      g.add(wheel);
    }
    return g;
  }

  private buildPlaceholderPerson(): THREE.Group {
    const g = new THREE.Group();
    const coatMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.84, metalness: 0 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.88, metalness: 0 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xb99278, roughness: 0.78, metalness: 0 });

    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.82, 12), pantsMat);
    legs.position.y = 0.41;
    const coat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.76, 14), coatMat);
    coat.position.y = 1.12;
    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 6, 10), coatMat);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.y = 1.44;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), skinMat);
    head.position.y = 1.66;
    g.add(legs, coat, shoulders, head);
    return g;
  }

  private async placeHero(name: "vehicle" | "person", slot: AssetSlot, pos: [number, number]): Promise<HeroHandle> {
    const root = new THREE.Group();
    this.dynamicGroup.add(root);

    let model: THREE.Object3D | null = null;
    if (slot.glbDataUrl) {
      try {
        const gltf = await this.loader.loadAsync(slot.glbDataUrl);
        model = gltf.scene;
      } catch {
        model = null;
      }
    }
    if (!model) {
      model = name === "vehicle" ? this.buildPlaceholderVehicle() : this.buildPlaceholderPerson();
    }
    root.add(model);

    let box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(V());
    const scale =
      slot.fitMode === "length"
        ? slot.fitValue / Math.max(0.01, size.x, size.z)
        : slot.fitValue / Math.max(0.01, size.y);
    model.scale.multiplyScalar(scale);
    model.updateMatrixWorld(true);

    box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(V());
    model.position.set(-center.x, -box.min.y, -center.z);
    root.position.set(pos[0], ROAD.y, pos[1]);
    root.updateMatrixWorld(true);
    const lbox = new THREE.Box3().setFromObject(model).applyMatrix4(root.matrixWorld.clone().invert());
    root.rotation.y = slot.yaw;
    root.updateMatrixWorld(true);

    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const mat = obj.material;
        if (slot.matte && mat instanceof THREE.MeshStandardMaterial) {
          mat.roughnessMap = null;
          mat.metalnessMap = null;
          mat.roughness = 0.8;
          mat.metalness = 0;
          mat.envMapIntensity = 0.55;
          mat.needsUpdate = true;
        }
      }
    });

    const handle: HeroHandle = {
      root,
      lbox,
      pt: (fx, fy, fz) =>
        root.localToWorld(
          V(
            lerp(lbox.min.x, lbox.max.x, fx),
            lerp(lbox.min.y, lbox.max.y, fy),
            lerp(lbox.min.z, lbox.max.z, fz),
          ),
        ),
      center: () => handle.pt(0.5, 0.5, 0.5),
    };
    return handle;
  }

  private addGlowSprite(
    map: THREE.Texture,
    color: THREE.Color,
    size: number,
    fog = false,
  ): THREE.Sprite {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map,
        color,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog,
        transparent: true,
      }),
    );
    s.scale.set(size, size, 1);
    this.dynamicGroup.add(s);
    return s;
  }

  private rebuildVehicleLights(vehicle: HeroHandle) {
    this.headlightSpots = [];
    this.headlightGlows = [];
    this.headlightHalos = [];
    this.smokeSprites = [];
    this.distantLights = [];

    const hlPositions = [vehicle.pt(1.0, 0.42, 0.22), vehicle.pt(1.0, 0.42, 0.78)];
    const tlPositions = [vehicle.pt(0.0, 0.5, 0.14), vehicle.pt(0.0, 0.5, 0.86)];
    const fwd = V(1, 0, 0).transformDirection(vehicle.root.matrixWorld);
    const side = V(0, 0, 1).transformDirection(vehicle.root.matrixWorld);
    const tgt = (p: THREE.Vector3, i: number) =>
      p.clone().addScaledVector(fwd, 30).add(V(0, -1.9, 0)).addScaledVector(side, i ? 2.0 : -2.0);

    for (let i = 0; i < hlPositions.length; i++) {
      const p = hlPositions[i]!;
      const spot = new THREE.SpotLight(0xffd7a0, 620, 0, 0.46, 0.75, 2);
      spot.position.copy(p);
      spot.target.position.copy(tgt(p, i));
      this.dynamicGroup.add(spot, spot.target);
      this.headlightSpots.push(spot);

      const g = this.addGlowSprite(this.glowTex, new THREE.Color(12, 9.5, 6.5), 0.55, false);
      g.position.copy(p).addScaledVector(fwd, 0.06);
      this.headlightGlows.push(g);

      const h = this.addGlowSprite(this.haloTex, new THREE.Color(0.9, 0.7, 0.45), 3.1, true);
      h.position.copy(p).addScaledVector(fwd, 0.4);
      this.headlightHalos.push(h);
    }

    this.headlightBounce = new THREE.PointLight(0xffc890, 3.0, 14, 2);
    this.headlightBounce.position
      .copy(hlPositions[0]!)
      .lerp(hlPositions[1]!, 0.5)
      .addScaledVector(fwd, 1.0)
      .add(V(0, -0.3, 0));
    this.dynamicGroup.add(this.headlightBounce);

    for (const p of tlPositions) {
      const tail = this.addGlowSprite(this.glowTex, new THREE.Color(2.8, 0.22, 0.08), 0.32, false);
      tail.position.copy(p).addScaledVector(fwd, -0.05);
    }

    // Volumetric headlight cone shader
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
      uniforms: {
        uTime: this.uTime,
        uColor: { value: new THREE.Color(1.0, 0.78, 0.5) },
        uInt: { value: 0.11 },
        uLen: { value: 32 },
        camPos: { value: V() },
        fogD: { value: this.params.scene.fogDensity },
      },
      vertexShader: `varying vec3 vW; varying vec3 vN; varying float vAlong; uniform float uLen;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vAlong = -position.y / uLen; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime, uInt, fogD; uniform vec3 uColor, camPos; varying vec3 vW; varying vec3 vN; varying float vAlong;
        float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
        void main(){ vec3 v = normalize(camPos - vW); float d = length(camPos - vW);
          float thick = pow(abs(dot(normalize(vN), v)), 1.6); float a = vAlong;
          float fall = smoothstep(0.0, 0.05, a) * pow(1.0 - a, 1.6) / (1.0 + a * 6.0);
          vec3 q = vW * 0.35 + vec3(uTime * 0.25, 0.0, uTime * 0.12);
          float nz = 0.55 + 0.9 * (n3(q) * 0.6 + n3(q * 2.3) * 0.4);
          gl_FragColor = vec4(uColor * uInt * thick * fall * nz * smoothstep(0.6, 3.5, d) * exp(-pow(d * fogD * 0.7, 2.0)), 1.0); }`,
    });
    this.beamMat = beamMat;

    for (let i = 0; i < hlPositions.length; i++) {
      const p = hlPositions[i]!;
      const cone = new THREE.ConeGeometry(4.4, 32, 42, 1, true);
      cone.translate(0, -16, 0);
      const mesh = new THREE.Mesh(cone, beamMat);
      mesh.position.copy(p);
      mesh.quaternion.setFromUnitVectors(V(0, -1, 0), tgt(p, i).sub(p).normalize());
      mesh.frustumCulled = false;
      this.dynamicGroup.add(mesh);
    }

    // Idle exhaust smoke
    this.exhaustPos = vehicle.pt(0.0, 0.16, 0.22);
    const rand = mulberry32(42);
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.smokeTex,
          color: 0xffffff,
          transparent: true,
          depthWrite: false,
          fog: true,
          opacity: 0,
        }),
      );
      s.userData = { off: i / 26, rot: rand() * 6.28, dr: (rand() - 0.5) * 0.6, sw: rand() * 2 - 1 };
      this.dynamicGroup.add(s);
      this.smokeSprites.push(s);
    }

    // Distant approaching headlights for the reveal shot
    for (const zOff of [-2.4, -0.9]) {
      const dl = this.addGlowSprite(this.glowTex, new THREE.Color(10, 9, 7.2), 2.8, false);
      dl.position.set(170, 0.95, zOff);
      dl.material.opacity = 0;
      this.distantLights.push(dl);
    }
  }

  public async syncCastAssets(assets: Record<AssetSlotKey, AssetSlot>, force = false) {
    const vKey = `${assets.vehicle.glbDataUrl ?? "proc"}:${assets.vehicle.yaw}:${assets.vehicle.fitValue}`;
    const pKey = `${assets.person.glbDataUrl ?? "proc"}:${assets.person.yaw}:${assets.person.fitValue}:${assets.person.matte}`;
    if (!force && this.loadedUrls.vehicle === vKey && this.loadedUrls.person === pKey) return;

    this.loadedUrls.vehicle = vKey;
    this.loadedUrls.person = pKey;

    this.dynamicGroup.clear();
    this.vehicleHero = await this.placeHero("vehicle", assets.vehicle, [0, 3.35]);
    this.personHero = await this.placeHero("person", assets.person, [1.3, 4.98]);
    if (this.disposed) return;

    this.headPos = this.personHero.pt(0.5, 0.92, 0.5);
    this.rebuildVehicleLights(this.vehicleHero);
  }

  public updateParams(next: EngineRenderParams) {
    const seedChanged = next.scene.seed !== this.params.scene.seed;
    const vegChanged =
      seedChanged ||
      next.scene.vegetationColorHex !== this.params.scene.vegetationColorHex ||
      next.scene.vegetationDensity !== this.params.scene.vegetationDensity;
    this.params = next;

    const fogColor = new THREE.Color(next.scene.fogHex);
    this.scene.fog = new THREE.FogExp2(fogColor, next.scene.fogDensity);
    this.skyMat.uniforms["horizon"]!.value.copy(fogColor);
    this.skyMat.uniforms["zenith"]!.value.set(next.scene.zenithHex ?? "#03060d");
    this.bloom.strength = next.scene.bloomStrength;
    this.finalMat.uniforms["vig"]!.value = next.scene.vignette;
    this.aaMat.uniforms["grain"]!.value = next.scene.grain;
    this.hemiLight.intensity = next.scene.ambientIntensity ?? 0.72;
    this.moonLight.intensity = next.scene.moonIntensity ?? 1.18;
    this.moonLight.color.set(next.scene.moonColorHex ?? "#a9bfff");
    this.sky.visible = next.scene.skyVisible !== false;
    this.roadGroup.visible = next.scene.roadVisible !== false;
    this.vegGroup.visible = next.scene.vegetationVisible !== false;
    if (this.vehicleHero?.root) this.vehicleHero.root.visible = next.scene.vehicleVisible !== false;
    if (this.personHero?.root) this.personHero.root.visible = next.scene.personVisible !== false;
    if (this.beamMat) {
      this.beamMat.uniforms["fogD"]!.value = next.scene.fogDensity;
    }

    if (vegChanged) {
      this.buildProceduralVegetation(next.scene.seed);
    }
    void this.syncCastAssets(next.assets, false);
  }

  public getTotalDuration(): number {
    const lastShotEnd = this.params.shots[this.params.shots.length - 1]?.t1 ?? 20;
    return Number((lastShotEnd + this.params.scene.blackTailSec).toFixed(2));
  }

  private aimCamera(pos: THREE.Vector3, target: THREE.Vector3, sx = 0, sy = 0) {
    this.camera.position.copy(pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const th = tv * this.camera.aspect;
    this.camera.rotateY(Math.atan(sx * th));
    this.camera.rotateX(-Math.atan(sy * tv));
  }

  private orbit(center: THREE.Vector3, radius: number, deg: number, y: number): THREE.Vector3 {
    const a = THREE.MathUtils.degToRad(deg);
    return V(center.x + radius * Math.cos(a), y, center.z + radius * Math.sin(a));
  }

  private setupShot(t: number): { shot: ShotSpec; dof: { focus: number; N: number } | null } | null {
    const shot = this.params.shots.find((s) => t >= s.t0 && t < s.t1) ?? null;
    if (!shot) return null;

    const p = clamp01((t - shot.t0) / Math.max(0.01, shot.t1 - shot.t0));
    const e = smooth(p);
    this.camera.setFocalLength(shot.focal);
    this.camera.near = 0.1;

    const vehCenter = this.vehicleHero ? this.vehicleHero.center() : V(0, 0.85, 3.35);
    const perCenter = this.personHero ? this.personHero.center() : V(1.3, 0.9, 4.98);
    const head = this.headPos;
    const farRoad = V(220, 0.95, -1.65);

    let pos = V(-26, 4, 14);
    let look = vehCenter;
    let sx = shot.shiftX;
    let sy = shot.shiftY;

    switch (shot.preset) {
      case "establish":
        pos = vlerp(V(-34.5, 12.2, 20.5), V(-24.5, 3.1, 12.4), e);
        look = vlerp(V(38, 12, -16), vehCenter, smooth((e - 0.05) / 0.85));
        sx = lerp(0, shot.shiftX, e);
        sy = lerp(0, shot.shiftY, e);
        break;
      case "vehicle":
        pos = vlerp(V(-22, 0.82, -5.8), V(-11.5, 0.88, -5.1), e);
        look = vehCenter;
        break;
      case "person":
        pos = this.orbit(perCenter, lerp(3.1, 2.55, e), lerp(155, 102, e), lerp(1.75, 1.62, e));
        look = head.clone().add(V(0, -0.18, 0));
        break;
      case "detail":
        pos = vlerp(V(2.4, 1.38, 4.6), V(1.65, 1.12, 3.95), e);
        look = V(0.92, 0.98, 3.71);
        break;
      case "closeup":
        pos = this.orbit(perCenter, lerp(1.55, 1.18, e), lerp(52, 40, e), 1.66);
        look = head;
        break;
      case "over_shoulder":
        pos = V(head.x - 1.15, head.y + 0.04, head.z + 0.65);
        look = vlerp(head.clone().add(V(3, -0.1, -1.5)), farRoad, smooth((e - 0.25) / 0.65));
        break;
      case "reveal":
        pos = vlerp(V(5.5, 1.15, 2.4), V(16.5, 1.05, 1.2), e);
        look = farRoad;
        break;
    }

    const drift = V(
      Math.sin(t * 0.71) * 0.012,
      Math.sin(t * 0.53 + 1.3) * 0.008,
      Math.sin(t * 0.61 + 2.1) * 0.012,
    );
    this.aimCamera(pos.clone().add(drift), look, sx, sy);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);

    const dof =
      shot.useDof && shot.focal >= 65
        ? { focus: Math.max(0.4, this.camera.position.distanceTo(look) - 0.08), N: shot.dofAperture }
        : null;

    return { shot, dof };
  }

  private drawTitles(t: number) {
    const { titleLine1, titleLine2, titleHideAfter } = this.params.scene;
    if (t > titleHideAfter || (!titleLine1.trim() && !titleLine2.trim())) return;

    const fadeStart = Math.max(0.5, titleHideAfter - 0.65);
    const alpha = 1 - smooth((t - fadeStart) / 0.45);
    if (alpha <= 0.01) return;

    const [line1Words, line2Words] = buildTypedTitleLines(
      titleLine1,
      titleLine2,
      0.15,
      Math.max(1.8, fadeStart - 0.6),
    );
    const scale = this.ow / 1920;
    const ctx = this.outCtx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `${Math.round(48 * scale)}px "Special Elite", "IBM Plex Mono", monospace`;
    ctx.textBaseline = "alphabetic";
    ctx.shadowColor = "rgba(255,220,170,0.35)";
    ctx.shadowBlur = 10 * scale;
    ctx.fillStyle = "rgba(236,228,212,0.95)";

    const typed = (words: { word: string; start: number; end: number }[]) => {
      let s = "";
      for (const item of words) {
        if (t < item.start) break;
        const n = Math.ceil(item.word.length * clamp01((t - item.start) / Math.max(0.05, item.end - item.start)));
        s += (s ? " " : "") + item.word.slice(0, n);
      }
      return s;
    };

    const spaced = (s: string, x: number, y: number) => {
      let cx = x;
      for (const ch of s) {
        ctx.fillText(ch, cx, y);
        cx += ctx.measureText(ch).width + 5 * scale;
      }
      return cx;
    };

    const baseX = 160 * scale;
    const ys = [this.bar + 575 * scale, this.bar + 645 * scale];
    let lastX = baseX;
    let lastY = ys[0]!;

    [line1Words, line2Words].forEach((words, idx) => {
      const s = typed(words);
      if (s) {
        lastY = ys[idx]!;
        lastX = spaced(s, baseX, lastY);
      }
    });

    if (Math.floor(t * 2.2) % 2 === 0) {
      ctx.fillRect(lastX + 4 * scale, lastY - 36 * scale, 22 * scale, 42 * scale);
    }
    ctx.restore();
  }

  public renderAt(t: number): ShotSpec | null {
    if (this.disposed) return null;
    this.uTime.value = t;
    const setup = this.setupShot(t);

    this.outCtx.fillStyle = "#000000";
    this.outCtx.fillRect(0, 0, this.ow, this.oh);
    if (!setup) return null;

    // Headlight level (optional flicker)
    const vehicleOn = this.params.scene.vehicleVisible !== false;
    if (this.vehicleHero?.root) this.vehicleHero.root.visible = vehicleOn;
    if (this.personHero?.root) this.personHero.root.visible = this.params.scene.personVisible !== false;
    this.vegGroup.visible = this.params.scene.vegetationVisible !== false;
    this.roadGroup.visible = this.params.scene.roadVisible !== false;
    this.sky.visible = this.params.scene.skyVisible !== false;
    const headlightsOn = this.params.scene.headlightsVisible !== false && this.roadGroup.visible !== false && vehicleOn;
    const flicker = !headlightsOn
      ? 0
      : this.params.scene.headlightFlicker
        ? Math.sin(t * 19.0) * Math.sin(t * 7.3) > 0.72
          ? 0.28
          : 1.0
        : 1.0;

    for (const s of this.headlightSpots) s.intensity = 620 * flicker;
    if (this.headlightBounce) this.headlightBounce.intensity = 3.0 * flicker;
    for (const g of this.headlightGlows) { g.visible = headlightsOn; g.material.opacity = flicker; }
    for (const h of this.headlightHalos) { h.visible = headlightsOn; h.material.opacity = flicker; }
    if (this.beamMat) {
      this.beamMat.uniforms["uInt"]!.value = 0.11 * flicker;
      this.beamMat.uniforms["camPos"]!.value.copy(this.camera.position);
    }

    // Idle exhaust drift
    const smokeOn = this.params.scene.smokeVisible !== false && headlightsOn;
    const life = 3.4;
    for (const s of this.smokeSprites) {
      s.visible = smokeOn;
      if (!smokeOn) continue;
      const ud = s.userData as { off: number; rot: number; dr: number; sw: number };
      const age = ((t / life + ud.off) % 1) * life;
      const k = age / life;
      s.position
        .copy(this.exhaustPos)
        .add(
          V(
            -0.45 * age - 0.04 * age * age,
            0.05 * age + 0.035 * age * age,
            ud.sw * 0.12 * age + 0.06 * Math.sin(t * 1.3 + ud.off * 9),
          ),
        );
      const sc = 0.12 + 0.52 * age;
      s.scale.set(sc, sc, 1);
      s.material.rotation = ud.rot + ud.dr * age;
      s.material.opacity = 0.13 * smooth(age / 0.35) * (1 - k) * (1 - k);
      const red = Math.exp(-age * 1.4) * 0.6;
      s.material.color.setRGB(0.16 + red * 0.55, 0.17, 0.21 - red * 0.05);
    }

    // Distant approaching reveal headlights in the final third
    const total = this.getTotalDuration();
    const revealAlpha = this.params.scene.distantRevealLights
      ? smooth((t - total * 0.64) / 2.2)
      : 0;
    for (const dl of this.distantLights) {
      dl.material.opacity = revealAlpha;
      dl.position.x = lerp(210, 125, revealAlpha);
    }

    this.sky.position.copy(this.camera.position);

    // Render scene -> optional DoF -> Bloom -> ACES Grade -> Grain -> 2.39:1 Composite
    this.renderer.setRenderTarget(this.rtScene);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    let src = this.rtScene;
    if (setup.dof) {
      const f = this.camera.getFocalLength() / 1000;
      const S = Math.max(setup.dof.focus, f * 1.5);
      this.dofMat.uniforms["tColor"]!.value = this.rtScene.texture;
      this.dofMat.uniforms["tDepth"]!.value = this.rtScene.depthTexture;
      this.dofMat.uniforms["near"]!.value = this.camera.near;
      this.dofMat.uniforms["far"]!.value = this.camera.far;
      this.dofMat.uniforms["focus"]!.value = S;
      this.dofMat.uniforms["K"]!.value = ((f * f) / (setup.dof.N * (S - f)) / 0.036) * this.rw * 0.5;
      this.renderer.setRenderTarget(this.rtA);
      this.dofQuad.render(this.renderer);
      src = this.rtA;
    }

    this.bloom.render(this.renderer, null as unknown as THREE.WebGLRenderTarget, src, 0, false);

    this.finalMat.uniforms["tDiffuse"]!.value = src.texture;
    this.finalMat.uniforms["fade"]!.value = smooth(t / 0.6);
    this.finalMat.uniforms["exposure"]!.value = setup.shot.exposure * (this.params.scene.exposureBias ?? 1);
    this.renderer.setRenderTarget(this.rtLDR);
    this.finalQuad.render(this.renderer);

    this.aaMat.uniforms["tDiffuse"]!.value = this.rtLDR.texture;
    this.aaMat.uniforms["seed"]!.value = (this.frameNo++ % 997) + t;
    this.renderer.setRenderTarget(null);
    this.aaQuad.render(this.renderer);

    this.outCtx.drawImage(this.renderer.domElement, 0, this.bar);
    this.drawTitles(t);
    return setup.shot;
  }

  public captureJpeg(t: number, quality = 0.94): string {
    this.renderAt(t);
    return this.outCanvas.toDataURL("image/jpeg", quality);
  }

  public dispose() {
    this.disposed = true;
    this.rtScene.dispose();
    this.rtA.dispose();
    this.rtLDR.dispose();
    this.bloom.dispose();
    this.dofQuad.dispose();
    this.finalQuad.dispose();
    this.aaQuad.dispose();
    this.glowTex.dispose();
    this.haloTex.dispose();
    this.smokeTex.dispose();
    this.renderer.dispose();
  }
}