import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { PerformanceSnapshot } from "../services/PerformanceController";
import type { CoreRuntimeState } from "../types/priyu";

interface SpatialCore3DProps {
  coreState: CoreRuntimeState;
  audioLevelRef: React.MutableRefObject<number>;
  performanceRef?: React.MutableRefObject<PerformanceSnapshot | null>;
  wireframeEnabled: boolean;
  reducedMotion: boolean;
  isDark: boolean;
}

const STATE_HEX: Record<CoreRuntimeState, number> = {
  standby: 0x00d9f5,
  listening: 0x22f3ff,
  processing: 0x38bdf8,
  speaking: 0x00f6ff,
  singing: 0x5eead4,
  searching: 0x7dd3fc,
  tool: 0x67e8f9,
  error: 0xf59e0b,
  mic_off: 0x64748b,
  sleeping: 0x334155,
};

// Detect software WebGL once for rendering cost pacing only (never changes scene geometry or layout)
function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement("canvas");
    const gl = probeCanvas.getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || "");
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

// Reusable scratch objects at module scope (zero per-frame GC)
const _targetColor = new THREE.Color();

export function SpatialCore3D({
  coreState,
  audioLevelRef,
  performanceRef,
  wireframeEnabled,
  reducedMotion,
  isDark,
}: SpatialCore3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglLost, setWebglLost] = useState(false);

  const stateRef = useRef<CoreRuntimeState>(coreState);
  const wireframeRef = useRef<boolean>(wireframeEnabled);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const isDarkRef = useRef<boolean>(isDark);

  useEffect(() => {
    stateRef.current = coreState;
  }, [coreState]);

  useEffect(() => {
    wireframeRef.current = wireframeEnabled;
  }, [wireframeEnabled]);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    isDarkRef.current = isDark;
  }, [isDark]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglLost(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 600);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(isDarkRef.current ? 0x020811 : 0xeef3f8, 0.065);

    const camera = new THREE.PerspectiveCamera(
      38,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 600),
      0.1,
      60
    );
    camera.position.set(0, 0.08, 6.1);

    // Studio environment reflection via RoomEnvironment + PMREMGenerator
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Balanced warm/cool studio lighting
    const hemiLight = new THREE.HemisphereLight(0x88d4ff, 0x0f172a, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe9d2, 1.35);
    keyLight.position.set(3.5, 4.0, 5.2);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x00e5ff, 1.15);
    rimLight.position.set(-4.0, 1.5, -3.5);
    scene.add(rimLight);

    const violetRimLight = new THREE.DirectionalLight(0x8b5cf6, 0.58);
    violetRimLight.position.set(3.2, -1.2, -3.4);
    scene.add(violetRimLight);

    // ---------------------------------------------------------
    // MATERIALS: Fresnel + Scanline Holographic Shader & PBR Armor Core
    // ---------------------------------------------------------
    const holoUniforms = {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(STATE_HEX[stateRef.current]) },
      uIntensity: { value: 1.0 },
      uSpeakAmp: { value: 0.0 },
    };

    const holoMaterial = new THREE.ShaderMaterial({
      uniforms: holoUniforms,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          vNormal = normalize(normalMatrix * normal);
          vWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uIntensity;
        uniform float uSpeakAmp;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        varying vec3 vWorldPos;

        void main() {
          vec3 N = normalize(vNormal);
          vec3 V = normalize(vViewPos);
          float fresnel = pow(1.0 - abs(dot(N, V)), 2.15);
          float scan = 0.87 + 0.13 * sin(vWorldPos.y * 26.0 - uTime * (1.8 + uSpeakAmp * 4.0));
          float alpha = clamp((0.16 + fresnel * 0.82) * scan, 0.0, 0.96);
          vec3 col = uColor * (0.95 + fresnel * 1.45) * uIntensity;
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });

    const wireMaterial = new THREE.LineBasicMaterial({
      color: STATE_HEX[stateRef.current],
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
    });

    const innerTitaniumMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1422,
      metalness: 0.88,
      roughness: 0.28,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
    });

    const brushedTrimMat = new THREE.MeshStandardMaterial({
      color: 0x1e2c3e,
      metalness: 0.92,
      roughness: 0.56,
    });

    const eyeGlowMat = new THREE.MeshStandardMaterial({
      color: 0xe0fcff,
      emissive: new THREE.Color(STATE_HEX[stateRef.current]),
      emissiveIntensity: 2.1,
      metalness: 0.1,
      roughness: 0.15,
    });

    const mouthGlowMat = new THREE.MeshStandardMaterial({
      color: 0xcffafe,
      emissive: new THREE.Color(STATE_HEX[stateRef.current]),
      emissiveIntensity: 0.55,
      metalness: 0.2,
      roughness: 0.22,
    });

    const roseGoldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xc88d7c,
      metalness: 0.9,
      roughness: 0.28,
    });

    // Helper to add wireframe edges to extruded armor geometry
    const wireGroup = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [
      holoMaterial,
      wireMaterial,
      innerTitaniumMat,
      brushedTrimMat,
      eyeGlowMat,
      mouthGlowMat,
      roseGoldTrimMat,
      envTex,
    ];

    const addEdges = (geo: THREE.BufferGeometry, parent: THREE.Object3D, pos?: [number, number, number], rot?: [number, number, number], threshold = 18) => {
      const edges = new THREE.EdgesGeometry(geo, threshold);
      const line = new THREE.LineSegments(edges, wireMaterial);
      if (pos) line.position.set(pos[0], pos[1], pos[2]);
      if (rot) line.rotation.set(rot[0], rot[1], rot[2]);
      parent.add(line);
      disposables.push(edges);
      return line;
    };

    // ---------------------------------------------------------
    // COMPOSITE 12-PART ARMORED HOLOGRAPHIC FACEPLATE
    // ---------------------------------------------------------
    const faceGroup = new THREE.Group();
    faceGroup.add(wireGroup);
    scene.add(faceGroup);

    // 1. Primary Armored Faceplate Silhouette (extruded, beveled, refined graceful contour — NOT a sphere)
    const faceplateShape = new THREE.Shape();
    faceplateShape.moveTo(0, 1.88);
    faceplateShape.lineTo(0.68, 1.72);
    faceplateShape.lineTo(1.12, 1.24);
    faceplateShape.lineTo(1.26, 0.56);
    faceplateShape.lineTo(1.16, -0.18);
    faceplateShape.lineTo(0.95, -0.84);
    faceplateShape.lineTo(0.56, -1.52);
    faceplateShape.lineTo(0.24, -1.84);
    faceplateShape.lineTo(-0.24, -1.84);
    faceplateShape.lineTo(-0.56, -1.52);
    faceplateShape.lineTo(-0.95, -0.84);
    faceplateShape.lineTo(-1.16, -0.18);
    faceplateShape.lineTo(-1.26, 0.56);
    faceplateShape.lineTo(-1.12, 1.24);
    faceplateShape.lineTo(-0.68, 1.72);
    faceplateShape.closePath();

    // Carve eye apertures cleanly out of the holographic shell
    const leftEyeHole = new THREE.Path();
    leftEyeHole.moveTo(-0.24, 0.34);
    leftEyeHole.lineTo(-0.92, 0.52);
    leftEyeHole.lineTo(-0.84, 0.24);
    leftEyeHole.lineTo(-0.28, 0.16);
    leftEyeHole.closePath();
    faceplateShape.holes.push(leftEyeHole);

    const rightEyeHole = new THREE.Path();
    rightEyeHole.moveTo(0.24, 0.34);
    rightEyeHole.lineTo(0.92, 0.52);
    rightEyeHole.lineTo(0.84, 0.24);
    rightEyeHole.lineTo(0.28, 0.16);
    rightEyeHole.closePath();
    faceplateShape.holes.push(rightEyeHole);

    const faceplateGeo = new THREE.ExtrudeGeometry(faceplateShape, {
      depth: 0.34,
      bevelEnabled: true,
      bevelSegments: 3,
      steps: 1,
      bevelSize: 0.08,
      bevelThickness: 0.16,
    });
    faceplateGeo.center();
    // Curve the outer faceplate slightly around Y for authentic sculpted helmet depth
    const fpPos = faceplateGeo.attributes.position;
    for (let i = 0; i < fpPos.count; i++) {
      const x = fpPos.getX(i);
      const y = fpPos.getY(i);
      const z = fpPos.getZ(i);
      const curveZ = -0.24 * x * x - 0.055 * y * y;
      fpPos.setZ(i, z + curveZ);
    }
    faceplateGeo.computeVertexNormals();
    disposables.push(faceplateGeo);

    const faceplateHolo = new THREE.Mesh(faceplateGeo, holoMaterial);
    faceGroup.add(faceplateHolo);
    addEdges(faceplateGeo, wireGroup, [0, 0, 0], [0, 0, 0], 16);

    // 2. Recessed Dark Titanium Inner Core (provides metallic studio reflection & contrast behind translucent holo)
    const coreShape = new THREE.Shape();
    coreShape.moveTo(0, 1.62);
    coreShape.lineTo(0.92, 1.18);
    coreShape.lineTo(1.06, 0.25);
    coreShape.lineTo(0.86, -0.82);
    coreShape.lineTo(0.32, -1.52);
    coreShape.lineTo(-0.32, -1.52);
    coreShape.lineTo(-0.86, -0.82);
    coreShape.lineTo(-1.06, 0.25);
    coreShape.lineTo(-0.92, 1.18);
    coreShape.closePath();
    const coreGeo = new THREE.ExtrudeGeometry(coreShape, {
      depth: 0.52,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.06,
      bevelThickness: 0.1,
    });
    coreGeo.center();
    disposables.push(coreGeo);
    const coreMesh = new THREE.Mesh(coreGeo, innerTitaniumMat);
    coreMesh.position.set(0, 0.02, -0.44);
    faceGroup.add(coreMesh);

    // 3. Forehead Crown Plate & Central Crest Ridge
    const crownShape = new THREE.Shape();
    crownShape.moveTo(0, 0.68);
    crownShape.lineTo(0.66, 0.52);
    crownShape.lineTo(0.46, -0.22);
    crownShape.lineTo(0, -0.34);
    crownShape.lineTo(-0.46, -0.22);
    crownShape.lineTo(-0.66, 0.52);
    crownShape.closePath();
    const crownGeo = new THREE.ExtrudeGeometry(crownShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.04,
      bevelThickness: 0.06,
    });
    crownGeo.center();
    disposables.push(crownGeo);
    const crownMesh = new THREE.Mesh(crownGeo, holoMaterial);
    crownMesh.position.set(0, 1.14, 0.22);
    crownMesh.rotation.x = -0.14;
    faceGroup.add(crownMesh);
    addEdges(crownGeo, wireGroup, [0, 1.14, 0.22], [-0.14, 0, 0], 18);

    // 4. Sculpted Brow Ridge Armor Plates (Left & Right)
    const browShape = new THREE.Shape();
    browShape.moveTo(0, 0.14);
    browShape.lineTo(0.78, 0.34);
    browShape.lineTo(0.84, 0.16);
    browShape.lineTo(0.06, -0.04);
    browShape.closePath();
    const browGeo = new THREE.ExtrudeGeometry(browShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.025,
      bevelThickness: 0.04,
    });
    disposables.push(browGeo);

    const rightBrow = new THREE.Mesh(browGeo, brushedTrimMat);
    rightBrow.position.set(0.14, 0.44, 0.22);
    rightBrow.rotation.y = -0.26;
    faceGroup.add(rightBrow);
    addEdges(browGeo, wireGroup, [0.14, 0.44, 0.22], [0, -0.26, 0], 18);

    const leftBrow = new THREE.Mesh(browGeo, brushedTrimMat);
    leftBrow.scale.x = -1;
    leftBrow.position.set(-0.14, 0.44, 0.22);
    leftBrow.rotation.y = 0.26;
    faceGroup.add(leftBrow);
    const leftBrowEdges = new THREE.EdgesGeometry(browGeo, 18);
    const leftBrowLine = new THREE.LineSegments(leftBrowEdges, wireMaterial);
    leftBrowLine.scale.x = -1;
    leftBrowLine.position.set(-0.14, 0.44, 0.22);
    leftBrowLine.rotation.y = 0.26;
    wireGroup.add(leftBrowLine);
    disposables.push(leftBrowEdges);

    // 5. Angular Glowing Optical Eye Visors (Left & Right)
    const eyeShape = new THREE.Shape();
    eyeShape.moveTo(0, 0.11);
    eyeShape.lineTo(0.64, 0.27);
    eyeShape.lineTo(0.57, 0.02);
    eyeShape.lineTo(0.05, -0.06);
    eyeShape.closePath();
    const eyeGeo = new THREE.ExtrudeGeometry(eyeShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelSegments: 1,
      bevelSize: 0.015,
      bevelThickness: 0.02,
    });
    disposables.push(eyeGeo);

    const rightEye = new THREE.Mesh(eyeGeo, eyeGlowMat);
    rightEye.position.set(0.25, 0.22, 0.08);
    rightEye.rotation.y = -0.24;
    faceGroup.add(rightEye);

    const leftEye = new THREE.Mesh(eyeGeo, eyeGlowMat);
    leftEye.scale.x = -1;
    leftEye.position.set(-0.25, 0.22, 0.08);
    leftEye.rotation.y = 0.24;
    faceGroup.add(leftEye);

    // 6. Sculpted Nose Bridge & Nasal Guard
    const noseShape = new THREE.Shape();
    noseShape.moveTo(0, 0.48);
    noseShape.lineTo(0.16, 0.34);
    noseShape.lineTo(0.22, -0.44);
    noseShape.lineTo(0, -0.58);
    noseShape.lineTo(-0.22, -0.44);
    noseShape.lineTo(-0.16, 0.34);
    noseShape.closePath();
    const noseGeo = new THREE.ExtrudeGeometry(noseShape, {
      depth: 0.2,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.03,
      bevelThickness: 0.06,
    });
    noseGeo.center();
    disposables.push(noseGeo);
    const noseMesh = new THREE.Mesh(noseGeo, holoMaterial);
    noseMesh.position.set(0, -0.08, 0.24);
    noseMesh.rotation.x = 0.08;
    faceGroup.add(noseMesh);
    addEdges(noseGeo, wireGroup, [0, -0.08, 0.24], [0.08, 0, 0], 18);

    // 7. Faceted Cheekbone Armor Plates (Left & Right)
    const cheekShape = new THREE.Shape();
    cheekShape.moveTo(0, 0.36);
    cheekShape.lineTo(0.76, 0.56);
    cheekShape.lineTo(0.86, -0.18);
    cheekShape.lineTo(0.32, -0.62);
    cheekShape.lineTo(0, -0.34);
    cheekShape.closePath();
    const cheekGeo = new THREE.ExtrudeGeometry(cheekShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.03,
      bevelThickness: 0.05,
    });
    disposables.push(cheekGeo);

    const rightCheek = new THREE.Mesh(cheekGeo, holoMaterial);
    rightCheek.position.set(0.28, -0.46, 0.06);
    rightCheek.rotation.y = -0.42;
    faceGroup.add(rightCheek);
    addEdges(cheekGeo, wireGroup, [0.28, -0.46, 0.06], [0, -0.42, 0], 18);

    const leftCheek = new THREE.Mesh(cheekGeo, holoMaterial);
    leftCheek.scale.x = -1;
    leftCheek.position.set(-0.28, -0.46, 0.06);
    leftCheek.rotation.y = 0.42;
    faceGroup.add(leftCheek);
    const leftCheekEdges = new THREE.EdgesGeometry(cheekGeo, 18);
    const leftCheekLine = new THREE.LineSegments(leftCheekEdges, wireMaterial);
    leftCheekLine.scale.x = -1;
    leftCheekLine.position.set(-0.28, -0.46, 0.06);
    leftCheekLine.rotation.y = 0.42;
    wireGroup.add(leftCheekLine);
    disposables.push(leftCheekEdges);

    // 8. Articulated Jaw & Chin Guard Group (subtly opens when speaking, strictly static when silent!)
    const jawGroup = new THREE.Group();
    jawGroup.position.set(0, -1.16, 0.08);
    faceGroup.add(jawGroup);

    const chinShape = new THREE.Shape();
    chinShape.moveTo(-0.5, 0.14);
    chinShape.lineTo(0.5, 0.14);
    chinShape.lineTo(0.36, -0.54);
    chinShape.lineTo(0.14, -0.68);
    chinShape.lineTo(-0.14, -0.68);
    chinShape.lineTo(-0.36, -0.54);
    chinShape.closePath();
    const chinGeo = new THREE.ExtrudeGeometry(chinShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.03,
      bevelThickness: 0.05,
    });
    chinGeo.center();
    disposables.push(chinGeo);
    const chinMesh = new THREE.Mesh(chinGeo, holoMaterial);
    chinMesh.position.set(0, -0.22, 0.08);
    jawGroup.add(chinMesh);

    const chinEdges = new THREE.EdgesGeometry(chinGeo, 18);
    const chinWire = new THREE.LineSegments(chinEdges, wireMaterial);
    chinWire.position.set(0, -0.22, 0.08);
    jawGroup.add(chinWire);
    disposables.push(chinEdges);

    // 9. Audio-Synchronized Mouth Aperture Bars (7 sculpted segments reflecting real audio amplitude)
    const mouthSegments: THREE.Mesh[] = [];
    const barGeo = new THREE.BoxGeometry(0.1, 0.055, 0.06);
    disposables.push(barGeo);
    for (let i = -3; i <= 3; i++) {
      const seg = new THREE.Mesh(barGeo, mouthGlowMat);
      seg.position.set(i * 0.135, -0.96, 0.26 - Math.abs(i) * 0.025);
      faceGroup.add(seg);
      mouthSegments.push(seg);
    }

    // 10. Left & Right Temple Actuator Pods with restrained rose-gold metallic rings
    const earGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.22, 6);
    earGeo.rotateZ(Math.PI / 2);
    disposables.push(earGeo);

    const earRingGeo = new THREE.TorusGeometry(0.27, 0.018, 8, 6);
    earRingGeo.rotateY(Math.PI / 2);
    disposables.push(earRingGeo);

    const rightEar = new THREE.Mesh(earGeo, brushedTrimMat);
    rightEar.position.set(1.31, 0.18, -0.35);
    faceGroup.add(rightEar);
    addEdges(earGeo, wireGroup, [1.31, 0.18, -0.35], [0, 0, 0], 18);

    const rightEarRing = new THREE.Mesh(earRingGeo, roseGoldTrimMat);
    rightEarRing.position.set(1.42, 0.18, -0.35);
    faceGroup.add(rightEarRing);

    const leftEar = new THREE.Mesh(earGeo, brushedTrimMat);
    leftEar.position.set(-1.31, 0.18, -0.35);
    faceGroup.add(leftEar);
    addEdges(earGeo, wireGroup, [-1.31, 0.18, -0.35], [0, 0, 0], 18);

    const leftEarRing = new THREE.Mesh(earRingGeo, roseGoldTrimMat);
    leftEarRing.position.set(-1.42, 0.18, -0.35);
    faceGroup.add(leftEarRing);

    // Subtle rose-gold metallic brow & cheekbone accent seams
    const browTrimGeo = new THREE.BoxGeometry(0.72, 0.018, 0.025);
    disposables.push(browTrimGeo);
    const rightBrowTrim = new THREE.Mesh(browTrimGeo, roseGoldTrimMat);
    rightBrowTrim.position.set(0.54, 0.64, 0.25);
    rightBrowTrim.rotation.set(0, -0.26, 0.24);
    faceGroup.add(rightBrowTrim);

    const leftBrowTrim = new THREE.Mesh(browTrimGeo, roseGoldTrimMat);
    leftBrowTrim.position.set(-0.54, 0.64, 0.25);
    leftBrowTrim.rotation.set(0, 0.26, -0.24);
    faceGroup.add(leftBrowTrim);

    const cheekTrimGeo = new THREE.BoxGeometry(0.56, 0.016, 0.022);
    disposables.push(cheekTrimGeo);
    const rightCheekTrim = new THREE.Mesh(cheekTrimGeo, roseGoldTrimMat);
    rightCheekTrim.position.set(0.74, -0.74, 0.09);
    rightCheekTrim.rotation.set(0, -0.42, 0.66);
    faceGroup.add(rightCheekTrim);

    const leftCheekTrim = new THREE.Mesh(cheekTrimGeo, roseGoldTrimMat);
    leftCheekTrim.position.set(-0.74, -0.74, 0.09);
    leftCheekTrim.rotation.set(0, 0.42, -0.66);
    faceGroup.add(leftCheekTrim);

    // 11. Subtle Peripheral Helmet Framing Brackets (Static architectural alignment, zero spinning junk)
    const bracketMat = new THREE.LineBasicMaterial({
      color: STATE_HEX[stateRef.current],
      transparent: true,
      opacity: 0.22,
    });
    disposables.push(bracketMat);
    const makeBracket = (sx: number, sy: number) => {
      const pts = [
        new THREE.Vector3(sx * 1.95, sy * 1.55, -0.5),
        new THREE.Vector3(sx * 2.25, sy * 1.55, -0.5),
        new THREE.Vector3(sx * 2.25, sy * 1.15, -0.5),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      disposables.push(geo);
      return new THREE.Line(geo, bracketMat);
    };
    scene.add(makeBracket(-1, 1));
    scene.add(makeBracket(1, 1));
    scene.add(makeBracket(-1, -1));
    scene.add(makeBracket(1, -1));

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Subtle pointer parallax (damped, completely off when reducedMotion is active)
    let pointerX = 0;
    let pointerY = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotionRef.current) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerX = ((e.clientX - rect.left) / rect.width - 0.5) * 0.18;
      pointerY = ((e.clientY - rect.top) / rect.height - 0.5) * 0.1;
    };
    const onPointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);

    // ResizeObserver for crisp responsive viewport
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(1, Math.floor(entry.contentRect.width));
      const h = Math.max(1, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    // Animation loop with real audio amplitude lip-sync & software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let smoothAmp = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || !gl.fenceSync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      if (!reducedMotionRef.current) {
        elapsed += dt;
      }

      const activeState = stateRef.current;
      const isAudioActive = activeState === "speaking" || activeState === "singing";
      const rawAmp = isAudioActive || activeState === "listening" ? Math.max(0, Math.min(1, audioLevelRef.current)) : 0;
      const dampRate = 1 - Math.exp(-16 * dt);
      smoothAmp += (rawAmp - smoothAmp) * dampRate;

      // Sync theme fog cleanly
      const fogHex = isDarkRef.current ? 0x020811 : 0xeef3f8;
      if (scene.fog instanceof THREE.FogExp2 && scene.fog.color.getHex() !== fogHex) {
        scene.fog.color.setHex(fogHex);
      }

      // Smoothly transition holographic accent tint based on genuine runtime state
      _targetColor.setHex(STATE_HEX[activeState]);
      const colDamp = 1 - Math.exp(-5 * dt);
      holoUniforms.uColor.value.lerp(_targetColor, colDamp);
      wireMaterial.color.lerp(_targetColor, colDamp);
      bracketMat.color.lerp(_targetColor, colDamp);
      eyeGlowMat.emissive.lerp(_targetColor, colDamp);
      mouthGlowMat.emissive.lerp(_targetColor, colDamp);

      holoUniforms.uTime.value = elapsed;
      holoUniforms.uSpeakAmp.value = isAudioActive ? smoothAmp : 0;
      holoUniforms.uIntensity.value =
        activeState === "mic_off"
          ? 0.42
          : isDarkRef.current
            ? 0.92 + (isAudioActive ? smoothAmp * 0.55 : 0) + (activeState === "listening" ? 0.16 : 0)
            : 0.72 + (isAudioActive ? smoothAmp * 0.45 : 0);

      wireGroup.visible = wireframeRef.current;
      wireMaterial.opacity = activeState === "mic_off" ? 0.28 : isDarkRef.current ? 0.68 : 0.48;

      // Drive real 3D visor eyes, brows, cheeks, jaw, and mouth aperture from 25-channel blendshapes
      const snap = performanceRef?.current;
      const bs = snap?.blendshapes;

      if (bs) {
        // Real 3D eye blink, squint & surprise widening
        const rightOpen = Math.max(
          0.08,
          1 - bs.eyeBlinkRight * 0.92 - bs.eyeSquintRight * 0.34 + bs.eyeWideRight * 0.32
        );
        const leftOpen = Math.max(
          0.08,
          1 - bs.eyeBlinkLeft * 0.92 - bs.eyeSquintLeft * 0.34 + bs.eyeWideLeft * 0.32
        );
        rightEye.scale.y = rightOpen;
        leftEye.scale.y = leftOpen;

        // Real 3D brow accents (inner up, outer up, frown/down tilt)
        rightBrowTrim.position.y = 0.64 + (bs.browInnerUp * 0.08 + bs.browOuterUpRight * 0.09 - bs.browDownRight * 0.1);
        leftBrowTrim.position.y = 0.64 + (bs.browInnerUp * 0.08 + bs.browOuterUpLeft * 0.09 - bs.browDownLeft * 0.1);
        rightBrowTrim.rotation.z = 0.24 - bs.browDownRight * 0.22 + bs.browInnerUp * 0.14;
        leftBrowTrim.rotation.z = -0.24 + bs.browDownLeft * 0.22 - bs.browInnerUp * 0.14;

        // Real 3D cheek trim elevation during genuine smile/laughter
        rightCheekTrim.position.y = -0.74 + bs.cheekSquintRight * 0.11;
        leftCheekTrim.position.y = -0.74 + bs.cheekSquintLeft * 0.11;

        // Coarticulated jaw drop & lip rounding/stretching driven by playback clock visemes
        const jawDrive = isAudioActive ? Math.max(0, bs.jawOpen * (1 - bs.mouthClose * 0.85)) : bs.jawOpen * 0.45;
        jawGroup.position.y = -1.16 - jawDrive * 0.18;

        const smileStretch = (bs.mouthSmileLeft + bs.mouthSmileRight) * 0.5;
        const roundness = Math.max(bs.mouthPucker, bs.mouthFunnel);
        const lipPress = (bs.mouthPressLeft + bs.mouthPressRight) * 0.5;
        const spreadFactor = 1 + smileStretch * 0.16 - roundness * 0.22;

        mouthGlowMat.emissiveIntensity = isAudioActive
          ? 0.8 + Math.max(smoothAmp, jawDrive) * 2.4
          : activeState === "listening"
            ? 0.36 + smoothAmp * 0.7
            : 0.24 + smileStretch * 0.3;

        for (let i = 0; i < mouthSegments.length; i++) {
          const seg = mouthSegments[i];
          const rel = i - 3;
          const centerWeight = 1 - Math.abs(rel) / 4.2;
          seg.position.x = rel * 0.135 * spreadFactor;
          // Smile curves corners softly upward; frown curves softly downward
          const cornerCurve = (Math.abs(rel) / 3) * (smileStretch * 0.08 - ((bs.mouthFrownLeft + bs.mouthFrownRight) * 0.5) * 0.07);
          seg.position.y = -0.96 + cornerCurve;
          const segHeight = Math.max(
            0.38,
            1.0 + jawDrive * centerWeight * 3.8 - lipPress * 0.52 + roundness * (rel === 0 ? 1.15 : 0.3)
          );
          seg.scale.y = segHeight;
        }
      } else {
        const mouthDrive = isAudioActive ? smoothAmp : 0;
        jawGroup.position.y = -1.16 - mouthDrive * 0.14;
        mouthGlowMat.emissiveIntensity = isAudioActive ? 0.75 + mouthDrive * 2.5 : activeState === "listening" ? 0.35 + smoothAmp * 0.8 : 0.22;
        for (let i = 0; i < mouthSegments.length; i++) {
          const seg = mouthSegments[i];
          const centerWeight = 1 - Math.abs(i - 3) / 4.2;
          seg.scale.y = 1.0 + mouthDrive * centerWeight * 3.4;
        }
      }

      // Eyes reflect state honestly (dim when mic off, bright focused glow when active)
      eyeGlowMat.emissiveIntensity =
        activeState === "mic_off"
          ? 0.25
          : activeState === "listening"
            ? 2.2 + smoothAmp * 1.1
            : isAudioActive
              ? 2.0 + smoothAmp * 1.2
              : activeState === "processing" || activeState === "searching"
                ? 1.7 + 0.35 * Math.sin(elapsed * 4.5)
                : 1.45;

      // Subtle restrained head posture coupled with pointer parallax (zero repetitive rocking)
      const rotDamp = 1 - Math.exp(-6 * dt);
      const headPitchRad = snap && !reducedMotionRef.current ? (snap.headPitchDeg * Math.PI) / 180 : 0;
      const headYawRad = snap && !reducedMotionRef.current ? (snap.headYawDeg * Math.PI) / 180 : 0;
      const headRollRad = snap && !reducedMotionRef.current ? (snap.headRollDeg * Math.PI) / 180 : 0;
      const targetRotY = reducedMotionRef.current ? 0 : pointerX + headYawRad;
      const targetRotX = reducedMotionRef.current ? 0 : pointerY + headPitchRad;
      faceGroup.rotation.y += (targetRotY - faceGroup.rotation.y) * rotDamp;
      faceGroup.rotation.x += (targetRotX - faceGroup.rotation.x) * rotDamp;
      faceGroup.rotation.z += (headRollRad - faceGroup.rotation.z) * rotDamp;

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      for (const item of disposables) {
        item.dispose();
      }
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [audioLevelRef]);

  if (webglLost) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <div className="text-center">
          <svg
            viewBox="0 0 220 260"
            className="mx-auto h-64 w-52 text-cyan-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-label="Holographic armored faceplate fallback"
          >
            <polygon points="110,16 172,38 202,94 192,172 152,226 110,248 68,226 28,172 18,94 48,38" opacity="0.7" />
            <polygon points="110,36 154,54 140,94 110,104 80,94 66,54" opacity="0.45" />
            <polygon points="48,108 94,120 90,132 54,126" fill="currentColor" opacity="0.85" />
            <polygon points="172,108 126,120 130,132 166,126" fill="currentColor" opacity="0.85" />
            <polygon points="110,118 122,174 110,186 98,174" opacity="0.6" />
            <line x1="78" y1="202" x2="142" y2="202" strokeWidth="3" opacity="0.8" />
          </svg>
          <p className="mt-2 text-xs text-[var(--priyu-text-muted)]">
            2D Core fallback active (WebGL context unavailable)
          </p>
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="h-full w-full" />;
}
