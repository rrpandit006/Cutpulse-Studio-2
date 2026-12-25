import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Maximize2, Minimize2, Sparkles } from 'lucide-react';
import { Stage3DConfig } from '../types/studio';
import { LiveAudioSpectrum } from '../utils/audioEngine';
import {
  exitNativeFullscreen,
  getNativeFullscreenElement,
  requestNativeFullscreen,
} from '../utils/fullscreen';

interface ThreeStageViewportProps {
  config: Stage3DConfig;
  onChangeConfig: (patch: Partial<Stage3DConfig>) => void;
  spectrumRef: React.MutableRefObject<LiveAudioSpectrum>;
  isPlaying: boolean;
  fullBleed: boolean;
  canvasRefOut: React.MutableRefObject<HTMLCanvasElement | null>;
}

const THEME_PALETTES: Record<
  Stage3DConfig['theme'],
  { bg: number; accent: number; secondary: number; platter: number; label: string }
> = {
  'obsidian-amber': {
    bg: 0x090b10,
    accent: 0xf59e0b,
    secondary: 0x0d9488,
    platter: 0xcbd5e1,
    label: 'Obsidian & Amber',
  },
  'cobalt-chrome': {
    bg: 0x070b14,
    accent: 0x38bdf8,
    secondary: 0x6366f1,
    platter: 0xe2e8f0,
    label: 'Cobalt Chrome',
  },
  'crimson-vinyl': {
    bg: 0x0d070a,
    accent: 0xf43f5e,
    secondary: 0xfb923c,
    platter: 0xd4d4d8,
    label: 'Crimson Vinyl',
  },
};

const CAMERA_PRESETS: Record<
  Stage3DConfig['cameraPreset'],
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  wide: { pos: [0, 3.6, 6.2], target: [0, 0.55, 0], label: 'Wide Stage' },
  'vinyl-macro': { pos: [1.65, 1.85, 2.35], target: [0, 0.68, 0], label: 'Vinyl Macro' },
  'low-hero': { pos: [-2.4, 1.05, 4.4], target: [0, 0.72, 0], label: 'Low Hero' },
  'top-orbit': { pos: [0.05, 6.4, 1.4], target: [0, 0.4, 0], label: 'Top Orbit' },
};

// Module-scope scratch math helpers (zero GC inside render loop)
const _vec3 = new THREE.Vector3();
const _targetVec = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scaleVec = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();

function createVinylGrooveTexture(accentHex: number, maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#0d0e12';
  ctx.fillRect(0, 0, size, size);

  // Concentric micro-grooves
  for (let r = 84; r < 246; r += 3) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    const alpha = r % 18 === 0 ? 0.22 : 0.08;
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = r % 18 === 0 ? 1.4 : 0.7;
    ctx.stroke();
  }

  // Center artist label
  const accentCss = '#' + accentHex.toString(16).padStart(6, '0');
  const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 82);
  grad.addColorStop(0, '#18181b');
  grad.addColorStop(0.55, accentCss);
  grad.addColorStop(1, '#0f172a');
  ctx.beginPath();
  ctx.arc(cx, cy, 82, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Spindle hole
  ctx.beginPath();
  ctx.arc(cx, cy, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#050608';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createStageFloorTextures(maxAnisotropy: number) {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;
  cCtx.fillStyle = '#11141c';
  cCtx.fillRect(0, 0, size, size);
  cCtx.strokeStyle = 'rgba(255,255,255,0.04)';
  cCtx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    cCtx.beginPath();
    cCtx.moveTo(i, 0);
    cCtx.lineTo(i, size);
    cCtx.stroke();
    cCtx.beginPath();
    cCtx.moveTo(0, i);
    cCtx.lineTo(size, i);
    cCtx.stroke();
  }

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#888888';
  rCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 600; i++) {
    const x = (Math.sin(i * 41.3) * 0.5 + 0.5) * size;
    const y = (Math.cos(i * 19.7) * 0.5 + 0.5) * size;
    const v = 90 + (i % 70);
    rCtx.fillStyle = `rgb(${v},${v},${v})`;
    rCtx.fillRect(x, y, 8, 8);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(8, 8);
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(8, 8);

  return { map, roughnessMap };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    12,
    size / 2,
    size / 2,
    size / 2
  );
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

export const ThreeStageViewport: React.FC<ThreeStageViewportProps> = ({
  config,
  onChangeConfig,
  spectrumRef,
  isPlaying,
  fullBleed,
  canvasRefOut,
}) => {
  const stageRootRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const configRef = useRef(config);
  configRef.current = config;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const fullBleedRef = useRef(fullBleed);
  fullBleedRef.current = fullBleed;
  const wakeTickRef = useRef<(() => void) | null>(null);

  const [dockCollapsed, setDockCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < 768
  );
  const [webglLost, setWebglLost] = useState(false);
  const [stageExpanded, setStageExpanded] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && stageExpanded) {
        setStageExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stageExpanded]);

  const toggleStageFullscreen = async () => {
    if (stageExpanded) {
      setStageExpanded(false);
      if (getNativeFullscreenElement()) {
        await exitNativeFullscreen();
      }
      return;
    }
    setStageExpanded(true);
    if (stageRootRef.current) {
      await requestNativeFullscreen(stageRootRef.current);
    }
  };

  const cameraPresetTransitionRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS[config.cameraPreset].pos),
    target: new THREE.Vector3(...CAMERA_PRESETS[config.cameraPreset].target),
  });

  useEffect(() => {
    const preset = CAMERA_PRESETS[config.cameraPreset];
    cameraPresetTransitionRef.current.pos.set(...preset.pos);
    cameraPresetTransitionRef.current.target.set(...preset.target);
    cameraPresetTransitionRef.current.active = true;
    wakeTickRef.current?.();
  }, [config.cameraPreset]);

  useEffect(() => {
    if (fullBleed || config.includeInReel || isPlaying) {
      wakeTickRef.current?.();
    }
  }, [fullBleed, config.includeInReel, config.theme, isPlaying]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL strictly via GPU renderer string
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true, // Enables instant Reel frame compositing
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = container.clientWidth || 720;
    const initH = container.clientHeight || 960;
    renderer.setSize(initW, initH);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);
    canvasRefOut.current = renderer.domElement;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const handleContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const palette = THEME_PALETTES[configRef.current.theme];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(palette.bg);
    scene.fog = new THREE.FogExp2(palette.bg, 0.045);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(44, initW / initH, 0.1, 100);
    const initialCam = CAMERA_PRESETS[configRef.current.cameraPreset];
    camera.position.set(...initialCam.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialCam.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 2.0;
    controls.maxDistance = 12.0;
    controls.addEventListener('start', () => {
      cameraPresetTransitionRef.current.active = false;
    });

    // Studio 3-point warm/cool lighting rig (single shadow-casting key light)
    const keyLight = new THREE.DirectionalLight(0xffeedd, 2.1);
    keyLight.position.set(4.5, 6.5, 4.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    const d = 4.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e1b2e, 0.85);
    scene.add(hemiLight);

    const rimLight = new THREE.PointLight(palette.accent, 6.5, 14, 1.6);
    rimLight.position.set(-3.2, 2.8, -3.0);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables: Array<{ dispose: () => void }> = [];

    // Grounded Stage Floor
    const floorTextures = createStageFloorTextures(maxAniso);
    const floorGeo = new THREE.CircleGeometry(24, 64);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTextures.map,
      roughnessMap: floorTextures.roughnessMap,
      roughness: 0.72,
      metalness: 0.28,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);
    disposables.push(floorGeo, floorMat, floorTextures.map, floorTextures.roughnessMap);

    // Soft radial contact shadow directly under turntable plinth
    const contactTex = createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(4.4, 4.4);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.65,
    });
    const contactPlane = new THREE.Mesh(contactGeo, contactMat);
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = 0.015;
    scene.add(contactPlane);
    disposables.push(contactGeo, contactMat, contactTex);

    // Composite Procedural Hero Subject: Analog Vinyl & Turntable Monolith (8 distinct parts)
    const turntableGroup = new THREE.Group();
    scene.add(turntableGroup);

    // 1. Machined isolation feet (4) grounded flush at y=0
    const footGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.14, 24);
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      metalness: 0.9,
      roughness: 0.2,
    });
    [
      [-1.18, 0.07, -0.95],
      [1.18, 0.07, -0.95],
      [-1.18, 0.07, 0.95],
      [1.18, 0.07, 0.95],
    ].forEach(([fx, fy, fz]) => {
      const foot = new THREE.Mesh(footGeo, brassMat);
      foot.position.set(fx, fy, fz);
      foot.castShadow = true;
      turntableGroup.add(foot);
    });
    disposables.push(footGeo, brassMat);

    // 2. Beveled ExtrudeGeometry Plinth Body
    const plinthShape = new THREE.Shape();
    const pw = 1.48;
    const pd = 1.22;
    const cr = 0.16;
    plinthShape.moveTo(-pw + cr, -pd);
    plinthShape.lineTo(pw - cr, -pd);
    plinthShape.quadraticCurveTo(pw, -pd, pw, -pd + cr);
    plinthShape.lineTo(pw, pd - cr);
    plinthShape.quadraticCurveTo(pw, pd, pw - cr, pd);
    plinthShape.lineTo(-pw + cr, pd);
    plinthShape.quadraticCurveTo(-pw, pd, -pw, pd - cr);
    plinthShape.lineTo(-pw, -pd + cr);
    plinthShape.quadraticCurveTo(-pw, -pd, -pw + cr, -pd);

    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 4,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x161922,
      roughness: 0.55,
      metalness: 0.25,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.y = 0.42;
    plinthMesh.castShadow = true;
    plinthMesh.receiveShadow = true;
    turntableGroup.add(plinthMesh);
    disposables.push(plinthGeo, plinthMat);

    // 3. Stepped Aluminum Platter (LatheGeometry)
    const platterPoints = [
      new THREE.Vector2(0.02, 0),
      new THREE.Vector2(1.06, 0),
      new THREE.Vector2(1.06, 0.09),
      new THREE.Vector2(1.01, 0.12),
      new THREE.Vector2(0.02, 0.12),
    ];
    const platterGeo = new THREE.LatheGeometry(platterPoints, 64);
    const platterMat = new THREE.MeshStandardMaterial({
      color: palette.platter,
      metalness: 0.92,
      roughness: 0.2,
    });
    const platterMesh = new THREE.Mesh(platterGeo, platterMat);
    platterMesh.position.set(-0.22, 0.46, 0);
    platterMesh.castShadow = true;
    turntableGroup.add(platterMesh);
    disposables.push(platterGeo, platterMat);

    // 4. Grooved Vinyl Disc with Procedural CanvasTexture
    const vinylTex = createVinylGrooveTexture(palette.accent, maxAniso);
    const vinylGeo = new THREE.CylinderGeometry(0.98, 0.98, 0.024, 64);
    const vinylMat = new THREE.MeshStandardMaterial({
      map: vinylTex,
      roughness: 0.28,
      metalness: 0.35,
    });
    const vinylMesh = new THREE.Mesh(vinylGeo, vinylMat);
    vinylMesh.position.set(-0.22, 0.595, 0);
    vinylMesh.castShadow = true;
    turntableGroup.add(vinylMesh);
    disposables.push(vinylGeo, vinylMat, vinylTex);

    // 5. Center Chrome Spindle
    const spindleGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.12, 16);
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      metalness: 0.96,
      roughness: 0.1,
    });
    const spindleMesh = new THREE.Mesh(spindleGeo, chromeMat);
    spindleMesh.position.set(-0.22, 0.64, 0);
    turntableGroup.add(spindleMesh);
    disposables.push(spindleGeo, chromeMat);

    // 6. Articulated Tonearm Gimbal + S-Curve Tube + Counterweight + Headshell
    const tonearmGroup = new THREE.Group();
    tonearmGroup.position.set(1.12, 0.46, -0.72);
    turntableGroup.add(tonearmGroup);

    const gimbalGeo = new THREE.CylinderGeometry(0.14, 0.17, 0.2, 24);
    const gimbalMesh = new THREE.Mesh(gimbalGeo, chromeMat);
    gimbalMesh.position.y = 0.1;
    tonearmGroup.add(gimbalMesh);

    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.21, 0.18),
      new THREE.Vector3(-0.04, 0.23, 0.52),
      new THREE.Vector3(-0.18, 0.22, 0.95),
      new THREE.Vector3(-0.46, 0.18, 1.24),
    ]);
    const armGeo = new THREE.TubeGeometry(armCurve, 32, 0.024, 12, false);
    const armMesh = new THREE.Mesh(armGeo, chromeMat);
    tonearmGroup.add(armMesh);

    const counterGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.16, 20);
    counterGeo.rotateX(Math.PI / 2);
    const counterMesh = new THREE.Mesh(counterGeo, brassMat);
    counterMesh.position.set(0, 0.21, -0.14);
    tonearmGroup.add(counterMesh);

    const headshellGeo = new THREE.BoxGeometry(0.09, 0.045, 0.16);
    const headshellMat = new THREE.MeshStandardMaterial({
      color: palette.accent,
      metalness: 0.65,
      roughness: 0.3,
    });
    const headshellMesh = new THREE.Mesh(headshellGeo, headshellMat);
    headshellMesh.position.set(-0.48, 0.17, 1.28);
    headshellMesh.rotation.y = 0.42;
    tonearmGroup.add(headshellMesh);
    disposables.push(gimbalGeo, armGeo, counterGeo, headshellGeo, headshellMat);

    // 7. Kinetic Strobe Pitch Slider & Rotary Knob accents
    const knobGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.07, 24);
    const knobMesh = new THREE.Mesh(knobGeo, brassMat);
    knobMesh.position.set(1.12, 0.49, 0.78);
    turntableGroup.add(knobMesh);
    disposables.push(knobGeo);

    // 8. Orbital Kinetic Halo Ring
    const haloGeo = new THREE.TorusGeometry(2.15, 0.028, 16, 96);
    const haloMat = new THREE.MeshStandardMaterial({
      color: palette.accent,
      emissive: palette.accent,
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.7,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.set(0, 0.9, 0);
    haloMesh.rotation.x = Math.PI * 0.42;
    scene.add(haloMesh);
    disposables.push(haloGeo, haloMat);

    // 64-Bar Radial InstancedMesh EQ Ring (strictly InstancedMesh for >20 repeated items)
    const barCount = 64;
    const barGeo = new THREE.BoxGeometry(0.1, 1, 0.18);
    barGeo.translate(0, 0.5, 0); // Pivot at bottom-center flush with ground
    const barMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.6,
      emissive: palette.accent,
      emissiveIntensity: 0.35,
    });
    const eqInstanced = new THREE.InstancedMesh(barGeo, barMat, barCount);
    eqInstanced.frustumCulled = false;
    eqInstanced.castShadow = true;
    scene.add(eqInstanced);
    disposables.push(barGeo, barMat);

    // Initialize instance colors once
    for (let i = 0; i < barCount; i++) {
      _color.setHex(i % 2 === 0 ? palette.accent : palette.secondary);
      eqInstanced.setColorAt(i, _color);
    }
    if (eqInstanced.instanceColor) eqInstanced.instanceColor.needsUpdate = true;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // ResizeObserver handles workspace switches & aspect ratio viewport changes cleanly
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(120, entry.contentRect.width);
        const h = Math.max(120, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let frameId = 0;
    let isLoopScheduled = false;
    let disposed = false;
    let lastTheme = configRef.current.theme;
    const clock = new THREE.Clock();

    function shouldKeepLoopAlive(): boolean {
      if (disposed || document.hidden) return false;
      return fullBleedRef.current || isPlayingRef.current;
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      isLoopScheduled = false;
      if (disposed) return;
      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.getElapsedTime();
      const cfg = configRef.current;
      const spec = spectrumRef.current;

      // Sync theme palette dynamically without rebuilding scene
      if (cfg.theme !== lastTheme) {
        lastTheme = cfg.theme;
        const nextPal = THEME_PALETTES[cfg.theme];
        (scene.background as THREE.Color).setHex(nextPal.bg);
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.setHex(nextPal.bg);
        }
        rimLight.color.setHex(nextPal.accent);
        haloMat.color.setHex(nextPal.accent);
        haloMat.emissive.setHex(nextPal.accent);
        barMat.emissive.setHex(nextPal.accent);
        headshellMat.color.setHex(nextPal.accent);
        for (let i = 0; i < barCount; i++) {
          _color.setHex(i % 2 === 0 ? nextPal.accent : nextPal.secondary);
          eqInstanced.setColorAt(i, _color);
        }
        if (eqInstanced.instanceColor) eqInstanced.instanceColor.needsUpdate = true;
      }

      // Smooth damped camera preset transition
      if (cameraPresetTransitionRef.current.active) {
        const dampAlpha = 1 - Math.exp(-5.5 * dt);
        camera.position.lerp(cameraPresetTransitionRef.current.pos, dampAlpha);
        controls.target.lerp(cameraPresetTransitionRef.current.target, dampAlpha);
        if (camera.position.distanceTo(cameraPresetTransitionRef.current.pos) < 0.02) {
          cameraPresetTransitionRef.current.active = false;
        }
      }
      controls.update();

      // Spin vinyl + idle gentle harmonic motion when paused
      const react = cfg.reactivity;
      const spinRate = isPlayingRef.current ? 1.8 * cfg.rotationSpeed : 0.35 * cfg.rotationSpeed;
      vinylMesh.rotation.y -= dt * spinRate;
      platterMesh.rotation.y -= dt * spinRate;

      const bassDrive = isPlayingRef.current
        ? spec.bass * react
        : 0.14 + 0.08 * Math.sin(elapsed * 2.4);
      const midDrive = isPlayingRef.current
        ? spec.mid * react
        : 0.12 + 0.06 * Math.cos(elapsed * 1.9);

      // Tonearm gently tracks onto record when playing
      tonearmGroup.rotation.y = THREE.MathUtils.damp(
        tonearmGroup.rotation.y,
        isPlayingRef.current ? 0.24 : 0.02,
        4.0,
        dt
      );

      // Halo ring reacts to bass & mid transients
      haloMesh.rotation.z = elapsed * 0.35 * cfg.rotationSpeed;
      haloMesh.rotation.x = Math.PI * 0.42 + Math.sin(elapsed * 0.9) * 0.08;
      const haloScale = 1 + bassDrive * 0.12;
      haloMesh.scale.set(haloScale, haloScale, haloScale);
      haloMat.emissiveIntensity = 1.0 + bassDrive * 2.2;
      rimLight.intensity = 4.5 + bassDrive * 9.0;

      // Update 64 radial EQ bars via zero-GC matrix composition
      const ringRadius = 2.85;
      for (let i = 0; i < barCount; i++) {
        const angle = (i / barCount) * Math.PI * 2;
        const binIdx = Math.floor((i / barCount) * Math.min(64, spec.bins.length));
        const rawBin = isPlayingRef.current
          ? (spec.bins[binIdx] ?? 0) / 255
          : 0.12 + 0.12 * Math.sin(elapsed * 3.0 + i * 0.45);
        const h = Math.max(0.12, 0.14 + rawBin * 1.85 * react + midDrive * 0.18);

        _vec3.set(Math.cos(angle) * ringRadius, 0.01, Math.sin(angle) * ringRadius);
        _targetVec.set(0, 1, 0);
        _quat.setFromAxisAngle(_targetVec, -angle);
        _scaleVec.set(1, h, 1);
        _mat4.compose(_vec3, _quat, _scaleVec);
        eqInstanced.setMatrixAt(i, _mat4);
      }
      eqInstanced.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (shouldKeepLoopAlive()) {
        isLoopScheduled = true;
        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = requestAnimationFrame(tick);
        }
      }
    }

    wakeTickRef.current = () => {
      if (!isLoopScheduled && !disposed) {
        clock.getDelta();
        isLoopScheduled = true;
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      wakeTickRef.current = null;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      canvasRefOut.current = null;
    };
  }, [canvasRefOut, spectrumRef]);

  return (
    <div
      ref={stageRootRef}
      className={
        fullBleed
          ? stageExpanded
            ? 'fixed inset-0 z-[70] w-screen h-[100dvh] bg-[#090B10] overflow-hidden'
            : 'relative w-full h-full min-h-[260px] bg-[#090B10] overflow-hidden'
          : 'fixed -left-[9999px] top-0 w-[720px] h-[960px] pointer-events-none opacity-0'
      }
      aria-hidden={!fullBleed}
    >
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="w-full h-full" />

      {fullBleed && webglLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#090B10] text-zinc-300 text-sm p-4 text-center">
          3D graphics context paused. Reload or switch tabs to restore WebGL rendering.
        </div>
      )}

      {fullBleed && (
        <>
          {/* Top-left semantic stage title */}
          <div className="absolute top-3 sm:top-4 left-4 sm:left-5 right-28 z-10 pointer-events-none">
            <p className="text-[11px] sm:text-xs font-medium text-amber-400">
              Live Audio-Reactive 3D Stage
            </p>
            <h2 className="text-sm sm:text-lg font-semibold text-zinc-100 truncate">
              Turntable Monolith · 64-Band Spectrum
            </h2>
          </div>

          {/* Top-right Full Screen Stage Toggle */}
          <button
            type="button"
            onClick={() => void toggleStageFullscreen()}
            className="absolute top-3 sm:top-4 right-3 sm:right-5 z-20 inline-flex items-center gap-1.5 px-3 min-h-[40px] sm:min-h-0 sm:py-1.5 touch-comfortable rounded-lg bg-[#13161D]/95 hover:bg-[#1B1F29] border border-white/15 text-xs font-medium text-zinc-100 shadow-lg"
          >
            {stageExpanded ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
                Exit
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
                Full Screen
              </>
            )}
          </button>

          {/* Collapsible Bottom Control Dock (solid/rgba without backdrop-filter over WebGL) */}
          <div
            className="absolute bottom-3 sm:bottom-5 left-1/2 -translate-x-1/2 z-10 w-[min(860px,94vw)] flex flex-col items-center"
          >
            <button
              type="button"
              onClick={() => setDockCollapsed((c) => !c)}
              className="mb-1.5 inline-flex items-center gap-1.5 px-3.5 min-h-[40px] sm:min-h-0 sm:py-1 rounded-lg sm:rounded-md bg-[#13161D]/95 border border-white/10 text-xs text-zinc-200 hover:text-white transition-colors whitespace-nowrap"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" /> Show Stage Controls
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" /> Hide Controls
                </>
              )}
            </button>

            {!dockCollapsed && (
              <div className="w-full max-h-[40vh] overflow-y-auto rounded-xl bg-[#13161D]/95 border border-white/10 p-3 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4 shadow-2xl">
                {/* Camera Presets */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  <span className="text-xs text-zinc-400 mr-1 shrink-0">Camera</span>
                  {(Object.keys(CAMERA_PRESETS) as Array<Stage3DConfig['cameraPreset']>).map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onChangeConfig({ cameraPreset: key })}
                        className={`px-2.5 min-h-[38px] sm:min-h-0 sm:py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          config.cameraPreset === key
                            ? 'bg-amber-500 text-zinc-950 font-semibold'
                            : 'bg-[#1B1F29] text-zinc-300 hover:text-white'
                        }`}
                      >
                        {CAMERA_PRESETS[key].label}
                      </button>
                    )
                  )}
                </div>

                {/* Lighting Themes */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
                  <span className="text-xs text-zinc-400 mr-1 shrink-0">Rig</span>
                  {(Object.keys(THEME_PALETTES) as Array<Stage3DConfig['theme']>).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onChangeConfig({ theme: key })}
                      className={`px-2.5 min-h-[38px] sm:min-h-0 sm:py-1.5 text-xs rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        config.theme === key
                          ? 'bg-zinc-100 text-zinc-950 font-semibold'
                          : 'bg-[#1B1F29] text-zinc-300 hover:text-white'
                      }`}
                    >
                      {THEME_PALETTES[key].label}
                    </button>
                  ))}
                </div>

                {/* Reactivity slider + Reel toggle */}
                <div className="flex items-center justify-between sm:justify-start gap-3">
                  <label className="flex items-center gap-2 text-xs text-zinc-300 whitespace-nowrap">
                    <span>Pulse</span>
                    <input
                      type="range"
                      min={0.4}
                      max={2.0}
                      step={0.1}
                      value={config.reactivity}
                      onChange={(e) => onChangeConfig({ reactivity: Number(e.target.value) })}
                      className="w-24 sm:w-20 accent-amber-500"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => onChangeConfig({ includeInReel: !config.includeInReel })}
                    className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] sm:min-h-0 sm:py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      config.includeInReel
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-[#1B1F29] text-zinc-400 border border-white/10'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {config.includeInReel ? 'In Reel Mix' : 'Add to Reel'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
