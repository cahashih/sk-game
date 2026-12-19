import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Fog,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  SRGBColorSpace,
  Scene,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import { DISTANCES_CONFIG } from '../../config/distances';
import { TRACK_SCENE as T, laneEdges } from '../../config/trackScene';
import { WORLD3D, type WorldQualityTier } from '../../config/world3d';
import {
  computeDistanceRaceLayout,
  normalizeS,
  projectOvalPosition,
} from '../../engine/trackGeometry';
import type { RacePanoramaId, RaceSimulationState, StadiumConfig } from '../../types/domain';
import { PANORAMA_SKY, isOutdoorsPanorama } from '../backdrop';
import type { ModelFrame } from '../raceModels';
import type { SceneCamera, Shot } from '../sceneCamera';
import { resolveIceColors } from '../trackPaint';
import {
  buildIndoorArenaWall,
  buildPanoramaCylinder,
  type BuiltPanorama,
} from './panorama';
import { sceneCameraWorldMatrix, sceneProjectionMatrix, sceneViewMatrix } from './projection';
import {
  createUnifiedSkaterPass,
  type UnifiedSkaterPass,
  type UnifiedSkaterResult,
} from './skaterPass';
import {
  createBoardAdTexture,
  createIceEnvTexture,
  createIceTextures,
  createMatTexture,
  createSnowTexture,
} from './textures';
import {
  buildOvalInfieldDisk,
  buildProfileSegment,
  buildTrackArcRibbon,
  buildTrackRing,
  mergeStaticGeometries,
  sampleOvalRingS,
  type ExtrudedProfilePoint,
} from './trackMeshes';

const OUTER_WALL_CHUNKS = 24;
const RED_LINE_HEX = '#c23c43';
const DIVIDER_DASH_HEX = '#c94349';

interface WallChunk {
  mesh: Mesh;
  midX: number;
  midY: number;
  ox: number;
  oy: number;
}

export interface RaceWorldRenderOutput {
  ok: boolean;
  skaters?: UnifiedSkaterResult;
}

export interface RaceWorldLayer {
  readonly contextLost: boolean;
  setSkaterMesh(suitData: ArrayBuffer): void;
  build(
    state: RaceSimulationState,
    stadium: StadiumConfig,
    panorama: RacePanoramaId,
    venueImages: readonly HTMLImageElement[]
  ): void;
  render(
    cam: SceneCamera,
    cssW: number,
    cssH: number,
    state: RaceSimulationState,
    shot: Shot,
    skaterRender?: { frame: ModelFrame; opacities: ReadonlyMap<string, number> }
  ): RaceWorldRenderOutput;
  setTier(tier: WorldQualityTier): void;
  dispose(): void;
}

function resolveHorizonFogHex(panorama: RacePanoramaId, indoor: boolean): string {
  if (indoor || panorama === 'indoor' || panorama === 'world_cup') return '#223146';
  if (panorama === 'arctic_aurora') return '#7f99b8';
  if (panorama === 'sunset') return '#cdb8c9';
  return '#dce8f4';
}

export function createRaceWorld(
  canvas: HTMLCanvasElement,
  initialTier: WorldQualityTier
): RaceWorldLayer | undefined {
  let currentTier = initialTier;
  let contextLost = false;

  // Some embedded browsers expose WebGL2 but reject new contexts.
  const context = canvas.getContext('webgl2', {
    antialias: initialTier.antialias, alpha: false, powerPreference: 'high-performance',
  });
  if (!context) return undefined;
  const renderer = new WebGLRenderer({
    canvas, context,
    antialias: initialTier.antialias,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = WORLD3D.exposure.outdoor;

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onRestored = () => { contextLost = false; };
  canvas.addEventListener('webglcontextrestored', onRestored);
  canvas.addEventListener('webglcontextlost', onContextLost);

  const scene = new Scene();
  const camera = new PerspectiveCamera();
  camera.matrixAutoUpdate = false;

  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const textures: Texture[] = [];
  const wallChunks: WallChunk[] = [];
  let panoBuilt: BuiltPanorama | null = null;
  let envTexture: Texture | null = null;
  let mastPoles: InstancedMesh | null = null;
  let mastHeads: InstancedMesh | null = null;
  let skaterPass: UnifiedSkaterPass | null = null;
  let lastCssW = 0;
  let lastCssH = 0;
  let lastPr = 0;
  let builtKey = '';

  const setSkaterMesh = (suitData: ArrayBuffer) => {
    if (skaterPass || contextLost) return;
    const isMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth <= 640 || window.innerHeight > window.innerWidth);
    skaterPass = createUnifiedSkaterPass(renderer, suitData, isMobile);
  };

  const clearScene = () => {
    panoBuilt?.dispose();
    panoBuilt = null;
    envTexture?.dispose();
    envTexture = null;
    mastPoles = null;
    mastHeads = null;
    wallChunks.length = 0;
    for (const g of geometries) g.dispose();
    geometries.length = 0;
    for (const m of materials) m.dispose();
    materials.length = 0;
    for (const t of textures) t.dispose();
    textures.length = 0;
    scene.environment = null;
    scene.fog = null;
    scene.clear();
  };

  const build = (
    state: RaceSimulationState,
    stadium: StadiumConfig,
    panorama: RacePanoramaId,
    venueImages: readonly HTMLImageElement[]
  ) => {
    const key = `${stadium.id}|${state.geometry.lapLengthM}|${state.distanceId}|${panorama}|${venueImages.map((i) => i.src).join(',')}`;
    if (key === builtKey) return;
    builtKey = key;
    clearScene();

    const geom = state.geometry;
    const outdoor = isOutdoorsPanorama(panorama) && !stadium.indoor;
    renderer.toneMappingExposure = outdoor ? WORLD3D.exposure.outdoor : WORLD3D.exposure.indoor;

    const skyHex = stadium.id === 'vologda_lokomotiv' ? '#b8d7f2' : PANORAMA_SKY[panorama];
    const fogHex = resolveHorizonFogHex(panorama, !outdoor);
    scene.background = new Color(skyHex);
    scene.fog = new Fog(fogHex, WORLD3D.fog.nearM, WORLD3D.fog.farM);

    envTexture = createIceEnvTexture(renderer, !outdoor, skyHex);
    scene.environment = currentTier.env ? envTexture : null;

    // Lighting (z-up)
    const hemi = new HemisphereLight(
      outdoor ? '#f5faff' : '#e4f1ff',
      outdoor ? '#d8e6f2' : '#4a5c75',
      outdoor ? 1.0 : WORLD3D.indoor.hemiIntensity
    );
    hemi.position.set(0, 0, 1);
    scene.add(hemi);

    if (outdoor) {
      const sun = new DirectionalLight('#fffaf0', 1.1);
      sun.position.set(-55, -35, 75);
      scene.add(sun);
      const fill = new DirectionalLight('#cfe5ff', 0.38);
      fill.position.set(60, 75, 40);
      scene.add(fill);
    } else {
      const roofLight = new DirectionalLight('#f1f7ff', WORLD3D.indoor.roofLightIntensity);
      roofLight.position.set(0, -18, 42);
      scene.add(roofLight);
      const span = geom.straightLengthM * 0.65;
      for (let i = 0; i < WORLD3D.indoor.lights; i += 1) {
        const u = WORLD3D.indoor.lights > 1 ? i / (WORLD3D.indoor.lights - 1) - 0.5 : 0;
        const pt = new PointLight('#f4f9ff', WORLD3D.indoor.pointLightIntensity, 160, 0);
        pt.position.set(u * span, 0, WORLD3D.indoor.lightHeightM);
        scene.add(pt);
      }
    }

    const samplesS = sampleOvalRingS(geom);
    const { inner, divider, outer, innerBoard, outerBoard } = laneEdges(geom.laneWidthM);

    // Oval bounds for centered outdoor panorama cylinder
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const s of samplesS) {
      const pt = projectOvalPosition(geom, s, outerBoard);
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const maxExtent = Math.hypot((maxX - minX) * 0.5, (maxY - minY) * 0.5);
    const panoRadius = Math.max(WORLD3D.panorama.radiusM, maxExtent + 28);

    const snowTex = createSnowTexture();
    const { colorMap: iceColorMap, roughnessMap: iceRoughMap } = createIceTextures();
    textures.push(snowTex, iceColorMap, iceRoughMap);
    const icePalette = resolveIceColors(stadium.iceHardness);

    if (outdoor) {
      // Ground disk out to outdoor panorama horizon
      const groundGeo = new CircleGeometry(panoRadius + 6, 96);
      groundGeo.translate(cx, cy, -0.05);
      const groundMat = new MeshStandardMaterial({
        color: WORLD3D.ground.snowOuter,
        map: snowTex,
        roughness: 1.0,
        metalness: 0,
        envMapIntensity: 0,
      });
      geometries.push(groundGeo);
      materials.push(groundMat);
      scene.add(new Mesh(groundGeo, groundMat));

      const infieldGeo = buildOvalInfieldDisk(geom, innerBoard, -0.015, samplesS);
      const infieldMat = new MeshStandardMaterial({
        color: WORLD3D.ground.snowInfield,
        map: snowTex,
        roughness: 1.0,
        metalness: 0,
        envMapIntensity: 0,
      });
      geometries.push(infieldGeo);
      materials.push(infieldMat);
      scene.add(new Mesh(infieldGeo, infieldMat));
    } else {
      // Concourse apron between outer boards and indoor arena wall
      const wallLat = outerBoard + WORLD3D.indoor.wall.offsetM;
      const apronGeo = buildTrackRing(geom, outerBoard, wallLat + 0.5, -0.02, samplesS, 6);
      const apronMat = new MeshStandardMaterial({
        color: WORLD3D.ground.indoorApron,
        roughness: 0.85,
        metalness: 0,
      });
      geometries.push(apronGeo);
      materials.push(apronMat);
      scene.add(new Mesh(apronGeo, apronMat));

      // Indoor icy infield + 4 m warm-up lane
      const warmupInner = innerBoard - WORLD3D.indoor.warmupWidthM;
      const warmupOuter = innerBoard - WORLD3D.indoor.warmupGapM;

      const infieldGeo = buildOvalInfieldDisk(geom, warmupInner, -0.012, samplesS);
      const infieldMat = new MeshStandardMaterial({
        color: WORLD3D.ground.indoorInfield,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: 0,
      });
      geometries.push(infieldGeo);
      materials.push(infieldMat);
      scene.add(new Mesh(infieldGeo, infieldMat));

      const warmupGeo = buildTrackRing(
        geom,
        warmupInner,
        warmupOuter,
        0.001,
        samplesS,
        WORLD3D.ice.scratchRepeatM
      );
      const warmupMat = new MeshStandardMaterial({
        color: WORLD3D.ground.indoorWarmup,
        map: iceColorMap,
        roughnessMap: iceRoughMap,
        roughness: WORLD3D.indoor.warmupRoughness,
        metalness: 0,
        envMapIntensity: 0.3,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      geometries.push(warmupGeo);
      materials.push(warmupMat);
      scene.add(new Mesh(warmupGeo, warmupMat));

      const warmupLineGeo = buildTrackRing(
        geom,
        warmupInner,
        warmupInner + WORLD3D.indoor.warmupLineWidthM,
        WORLD3D.ice.markZ,
        samplesS
      );
      const warmupLineMat = new MeshBasicMaterial({
        color: WORLD3D.ground.indoorWarmupLine,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      geometries.push(warmupLineGeo);
      materials.push(warmupLineMat);
      scene.add(new Mesh(warmupLineGeo, warmupLineMat));

      // Arena roof plane + emissive ceiling light strips so no sky leaks above stands
      const roofZ = WORLD3D.indoor.wall.heightM;
      const roofGeo = buildOvalInfieldDisk(geom, wallLat + 1, roofZ, samplesS);
      const roofMat = new MeshBasicMaterial({
        color: WORLD3D.indoor.wall.roofColor,
        fog: false,
        side: DoubleSide,
      });
      geometries.push(roofGeo);
      materials.push(roofMat);
      scene.add(new Mesh(roofGeo, roofMat));

      const strips = WORLD3D.indoor.wall.ceilingStripsPerSide;
      const stripGeo = new BoxGeometry(7.5, 1.3, 0.25);
      const stripMat = new MeshBasicMaterial({ color: '#f1f7ff', fog: false });
      geometries.push(stripGeo);
      materials.push(stripMat);
      const stripSpan = geom.straightLengthM * 0.8;
      const stripLat = geom.innerCurveRadiusM + geom.laneWidthM * 0.5;
      const stripInst = new InstancedMesh(stripGeo, stripMat, strips * 2);
      const stripMat4 = new Matrix4();
      let sIdx = 0;
      for (const ySign of [-1, 1]) {
        for (let i = 0; i < strips; i += 1) {
          const u = strips > 1 ? i / (strips - 1) - 0.5 : 0;
          stripMat4.makeTranslation(u * stripSpan, ySign * stripLat, roofZ - 0.35);
          stripInst.setMatrixAt(sIdx++, stripMat4);
        }
      }
      stripInst.instanceMatrix.needsUpdate = true;
      scene.add(stripInst);
    }

    // Racing ice sheet
    const iceGeo = buildTrackRing(
      geom,
      innerBoard,
      outerBoard,
      0,
      samplesS,
      WORLD3D.ice.scratchRepeatM
    );
    const iceColor = new Color(outdoor ? icePalette.mid : icePalette.far).lerp(
      new Color(WORLD3D.ice.tint),
      0.55
    );
    const iceMat = new MeshStandardMaterial({
      color: iceColor,
      map: iceColorMap,
      roughnessMap: iceRoughMap,
      roughness: WORLD3D.ice.roughness,
      metalness: WORLD3D.ice.metalness,
      envMapIntensity: WORLD3D.ice.envIntensity,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    geometries.push(iceGeo);
    materials.push(iceMat);
    scene.add(new Mesh(iceGeo, iceMat));

    // Contrasting inner ice-edge lip separating infield snow/warmup from racing lane
    const edgeLipGeo = buildTrackRing(
      geom,
      innerBoard,
      innerBoard + WORLD3D.ice.edgeLipWidthM,
      0.002,
      samplesS
    );
    const edgeLipMat = new MeshStandardMaterial({
      color: WORLD3D.ice.edgeLipColor,
      roughness: 0.78,
      metalness: 0,
      envMapIntensity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    geometries.push(edgeLipGeo);
    materials.push(edgeLipMat);
    scene.add(new Mesh(edgeLipGeo, edgeLipMat));

    // ISU lane markings (merged into 2 static draw calls total instead of ~160 meshes)
    const markZ = WORLD3D.ice.markZ;
    const redMat = new MeshBasicMaterial({
      color: RED_LINE_HEX,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    materials.push(redMat);

    const redGeos: BufferGeometry[] = [];
    const redLineHalf = Math.max(T.redWidth, WORLD3D.ice.lineWidthM) * 0.5;
    for (const lat of [inner, outer]) {
      redGeos.push(buildTrackRing(geom, lat - redLineHalf, lat + redLineHalf, markZ, samplesS));
    }

    const halfDiv = T.dividerWidth * 0.5;
    if (DISTANCES_CONFIG[state.distanceId].hasCrossovers) {
      const dashMat = new MeshBasicMaterial({
        color: DIVIDER_DASH_HEX,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      materials.push(dashMat);
      const period = 2.6;
      const dashOn = 1.5;
      const dashGeos: BufferGeometry[] = [];
      for (let s = 0; s < geom.lapLengthM; s += period) {
        const sEnd = Math.min(geom.lapLengthM, s + dashOn);
        if (sEnd <= s) continue;
        dashGeos.push(buildTrackArcRibbon(geom, s, sEnd, divider - halfDiv, divider + halfDiv, markZ, 0.8));
      }
      if (dashGeos.length > 0) {
        const mergedDash = mergeStaticGeometries(dashGeos);
        geometries.push(mergedDash);
        scene.add(new Mesh(mergedDash, dashMat));
      }
    } else {
      const whiteLineMat = new MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.62,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      materials.push(whiteLineMat);
      const geo = buildTrackRing(geom, divider - halfDiv, divider + halfDiv, markZ, samplesS);
      geometries.push(geo);
      scene.add(new Mesh(geo, whiteLineMat));
    }

    // Staggered start lines + finish line (merged into the single red-line mesh)
    const layout = computeDistanceRaceLayout(geom, state.distanceId, state.category);
    if (layout.innerStartS !== layout.outerStartS) {
      const sInner = normalizeS(layout.innerStartS, geom.lapLengthM);
      if (sInner >= 0.6) {
        redGeos.push(
          buildTrackArcRibbon(
            geom,
            sInner - T.redWidth * 0.5,
            sInner + T.redWidth * 0.5,
            inner,
            divider,
            markZ,
            0.5
          )
        );
      }
      const sOuter = normalizeS(layout.outerStartS, geom.lapLengthM);
      if (sOuter >= 0.6) {
        redGeos.push(
          buildTrackArcRibbon(
            geom,
            sOuter - T.redWidth * 0.5,
            sOuter + T.redWidth * 0.5,
            divider,
            outer,
            markZ,
            0.5
          )
        );
      }
    }
    redGeos.push(
      buildTrackArcRibbon(
        geom,
        -T.redWidth * 0.5,
        T.redWidth * 0.5,
        inner,
        outer,
        markZ,
        0.5
      )
    );
    const mergedRed = mergeStaticGeometries(redGeos);
    geometries.push(mergedRed);
    scene.add(new Mesh(mergedRed, redMat));

    // Inner track curb / snow ridge
    if (outdoor) {
      const shadowLip = buildTrackRing(
        geom,
        innerBoard - 0.14,
        innerBoard + 0.04,
        0.002,
        samplesS
      );
      const lipMat = new MeshBasicMaterial({
        color: WORLD3D.outdoor.banks.shadowColor,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      geometries.push(shadowLip);
      materials.push(lipMat);
      scene.add(new Mesh(shadowLip, lipMat));
    }
    const innerProfile: readonly ExtrudedProfilePoint[] = outdoor
      ? [
          { latOffset: innerBoard - WORLD3D.innerEdge.outdoorRidgeWidthM, z: -0.01, v: 0 },
          {
            latOffset: innerBoard - WORLD3D.innerEdge.outdoorRidgeWidthM * 0.45,
            z: WORLD3D.innerEdge.outdoorRidgeHeightM,
            v: 0.5,
          },
          { latOffset: innerBoard, z: 0.02, v: 1 },
        ]
      : [
          { latOffset: innerBoard - 0.2, z: 0, v: 0 },
          { latOffset: innerBoard - 0.2, z: WORLD3D.innerEdge.indoorCurbHeightM, v: 0.8 },
          { latOffset: innerBoard, z: WORLD3D.innerEdge.indoorCurbHeightM, v: 0.9 },
          { latOffset: innerBoard, z: 0, v: 1 },
        ];
    const innerEdge = buildProfileSegment(geom, 0, geom.lapLengthM, innerProfile, 3.0, 1.2);
    const innerMat = new MeshStandardMaterial({
      color: outdoor ? WORLD3D.outdoor.banks.color : '#2563eb',
      map: outdoor ? snowTex : null,
      roughness: outdoor ? 0.88 : 0.45,
      metalness: 0,
    });
    geometries.push(innerEdge.geometry);
    materials.push(innerMat);
    scene.add(new Mesh(innerEdge.geometry, innerMat));

    // Outer boundary chunks (mats / snowbanks / dasher boards)
    const edgeStyle = WORLD3D.edgeStyle[stadium.id] ?? (outdoor ? 'snowbank' : 'boards');
    let outerProfile: readonly ExtrudedProfilePoint[];
    let outerMat: Material;
    let uvLen = 2.0;

    if (edgeStyle === 'mats') {
      const matTex = createMatTexture();
      textures.push(matTex);
      const { heightM, depthM, bayM } = WORLD3D.outdoor.mats;
      uvLen = bayM;
      outerProfile = [
        { latOffset: outerBoard, z: 0, v: 0 },
        { latOffset: outerBoard, z: heightM, v: 1 },
        { latOffset: outerBoard + depthM, z: heightM, v: 0.92 },
        { latOffset: outerBoard + depthM, z: -0.02, v: 0 },
      ];
      outerMat = new MeshStandardMaterial({
        map: matTex,
        roughness: 0.72,
        metalness: 0.02,
      });
    } else if (edgeStyle === 'boards') {
      const boardTex = createBoardAdTexture();
      textures.push(boardTex);
      const { heightM, depthM } = WORLD3D.indoor.boards;
      uvLen = 4.2;
      outerProfile = [
        { latOffset: outerBoard, z: 0, v: 0 },
        { latOffset: outerBoard, z: heightM, v: 1 },
        { latOffset: outerBoard + depthM, z: heightM, v: 0.96 },
        { latOffset: outerBoard + depthM, z: -0.02, v: 0 },
      ];
      outerMat = new MeshStandardMaterial({
        map: boardTex,
        roughness: 0.48,
        metalness: 0.05,
      });
    } else {
      const { heightM, widthM, color } = WORLD3D.outdoor.banks;
      uvLen = 4.0;
      outerProfile = [
        { latOffset: outerBoard, z: 0, v: 0 },
        { latOffset: outerBoard + widthM * 0.45, z: heightM, v: 0.5 },
        { latOffset: outerBoard + widthM, z: -0.02, v: 1 },
      ];
      outerMat = new MeshStandardMaterial({
        color,
        map: snowTex,
        roughness: 0.9,
        metalness: 0,
      });
    }
    materials.push(outerMat);

    const chunkLen = geom.lapLengthM / OUTER_WALL_CHUNKS;
    for (let c = 0; c < OUTER_WALL_CHUNKS; c += 1) {
      const sMid = (c + 0.5) * chunkLen;
      const seg = buildProfileSegment(
        geom,
        c * chunkLen,
        (c + 1) * chunkLen,
        outerProfile,
        uvLen,
        1.0
      );
      const midTrack = projectOvalPosition(geom, sMid, outerBoard);
      const ox = Math.sin(midTrack.headingRad);
      const oy = -Math.cos(midTrack.headingRad);
      geometries.push(seg.geometry);
      const mesh = new Mesh(seg.geometry, outerMat);
      scene.add(mesh);
      wallChunks.push({ mesh, midX: midTrack.x, midY: midTrack.y, ox, oy });
    }

    // Outdoor stadium lighting masts
    if (outdoor && WORLD3D.outdoor.masts.count > 0) {
      const count = WORLD3D.outdoor.masts.count;
      const { heightM, ringM, poleColor, lampColor } = WORLD3D.outdoor.masts;
      const poleGeo = new CylinderGeometry(0.16, 0.3, heightM, 8);
      poleGeo.rotateX(Math.PI / 2);
      poleGeo.translate(0, 0, heightM * 0.5);

      const headGeo = new BoxGeometry(1.7, 0.42, 0.65);
      headGeo.translate(0, 0, heightM + 0.3);

      const poleMat = new MeshStandardMaterial({ color: poleColor, roughness: 0.6, metalness: 0.5 });
      const headMat = new MeshBasicMaterial({ color: lampColor });
      geometries.push(poleGeo, headGeo);
      materials.push(poleMat, headMat);

      mastPoles = new InstancedMesh(poleGeo, poleMat, count);
      mastHeads = new InstancedMesh(headGeo, headMat, count);
      const mat4 = new Matrix4();
      for (let i = 0; i < count; i += 1) {
        const s = ((i + 0.5) / count) * geom.lapLengthM;
        const pos = projectOvalPosition(geom, s, outerBoard + ringM);
        const angle = Math.atan2(cy - pos.y, cx - pos.x) - Math.PI / 2;
        mat4.makeRotationZ(angle).setPosition(pos.x, pos.y, 0);
        mastPoles.setMatrixAt(i, mat4);
        mastHeads.setMatrixAt(i, mat4);
      }
      mastPoles.instanceMatrix.needsUpdate = true;
      mastHeads.instanceMatrix.needsUpdate = true;
      mastPoles.visible = currentTier.masts;
      mastHeads.visible = currentTier.masts;
      scene.add(mastPoles, mastHeads);
    }

    // 3D orange ISU curve blocks + taller red/white turn entry & exit cones
    {
      const { curveM, straightM } = geom.segmentLengthS;
      const {
        blockColor,
        blockWidthM,
        blockHeightM,
        gateConeRadiusM,
        gateConeHeightM,
        gateBaseColor,
        gateBandColor,
      } = WORLD3D.curveMarkers;

      const blockMatrices: Matrix4[] = [];
      for (const curveStart of [0, curveM + straightM]) {
        for (let d = 2; d < curveM - 1; d += T.blockPitch) {
          const sBase = curveStart + d;
          for (const lat of [inner, divider]) {
            const pos = projectOvalPosition(geom, sBase, lat);
            blockMatrices.push(
              new Matrix4().makeRotationZ(pos.headingRad).setPosition(pos.x, pos.y, 0)
            );
          }
        }
      }
      if (blockMatrices.length > 0) {
        const blockGeo = new CylinderGeometry(
          blockWidthM * 0.36,
          blockWidthM * 0.56,
          blockHeightM,
          6
        );
        blockGeo.rotateX(Math.PI / 2);
        blockGeo.translate(0, 0, blockHeightM * 0.5);
        const blockMat = new MeshStandardMaterial({
          color: blockColor,
          roughness: 0.55,
          metalness: 0,
        });
        const blocksMesh = new InstancedMesh(blockGeo, blockMat, blockMatrices.length);
        blockMatrices.forEach((m, idx) => blocksMesh.setMatrixAt(idx, m));
        blocksMesh.instanceMatrix.needsUpdate = true;
        geometries.push(blockGeo);
        materials.push(blockMat);
        scene.add(blocksMesh);
      }

      const gateMatrices: Matrix4[] = [];
      const boundaries = [0, curveM, curveM + straightM, curveM * 2 + straightM];
      for (const sGate of boundaries) {
        // Keep the s = 0 finish line clear across the divider; place inner boundary cone on the lip.
        const lats = sGate === 0 ? [innerBoard + 0.08] : [inner, divider];
        for (const lat of lats) {
          const pos = projectOvalPosition(geom, sGate, lat);
          gateMatrices.push(
            new Matrix4().makeRotationZ(pos.headingRad).setPosition(pos.x, pos.y, 0)
          );
        }
      }
      if (gateMatrices.length > 0) {
        const baseH = gateConeHeightM * 0.55;
        const tipH = gateConeHeightM - baseH;
        const midR = gateConeRadiusM * 0.52;

        const baseGeo = new CylinderGeometry(midR, gateConeRadiusM, baseH, 10);
        baseGeo.rotateX(Math.PI / 2);
        baseGeo.translate(0, 0, baseH * 0.5);

        const tipGeo = new CylinderGeometry(0.03, midR, tipH, 10);
        tipGeo.rotateX(Math.PI / 2);
        tipGeo.translate(0, 0, baseH + tipH * 0.5);

        const baseMat = new MeshStandardMaterial({
          color: gateBaseColor,
          roughness: 0.5,
          metalness: 0,
        });
        const tipMat = new MeshStandardMaterial({
          color: gateBandColor,
          roughness: 0.45,
          metalness: 0,
        });
        const baseCones = new InstancedMesh(baseGeo, baseMat, gateMatrices.length);
        const tipCones = new InstancedMesh(tipGeo, tipMat, gateMatrices.length);
        gateMatrices.forEach((m, idx) => {
          baseCones.setMatrixAt(idx, m);
          tipCones.setMatrixAt(idx, m);
        });
        baseCones.instanceMatrix.needsUpdate = true;
        tipCones.instanceMatrix.needsUpdate = true;
        geometries.push(baseGeo, tipGeo);
        materials.push(baseMat, tipMat);
        scene.add(baseCones, tipCones);
      }
    }

    // Panorama backdrop: oval-hugging wall indoors, 360 cylinder outdoors
    panoBuilt = outdoor
      ? buildPanoramaCylinder(cx, cy, panoRadius, stadium.id, venueImages)
      : buildIndoorArenaWall(geom, outerBoard + WORLD3D.indoor.wall.offsetM, stadium.id, venueImages);
    if (panoBuilt.mesh) scene.add(panoBuilt.mesh);
  };

  const render = (
    cam: SceneCamera,
    cssW: number,
    cssH: number,
    _state: RaceSimulationState,
    shot: Shot,
    skaterRender?: { frame: ModelFrame; opacities: ReadonlyMap<string, number> }
  ): RaceWorldRenderOutput => {
    if (contextLost) return { ok: false };
    try {
      if (renderer.getContext().isContextLost()) {
        contextLost = true;
        return { ok: false };
      }
    } catch {
      contextLost = true;
      return { ok: false };
    }

    const devicePr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const isMobile = cssW <= 640 || cssH > cssW;
    const capPr = isMobile
      ? Math.min(currentTier.pixelRatio, WORLD3D.quality.mobileMaxPixelRatio)
      : currentTier.pixelRatio;
    const pr = Math.min(devicePr, capPr);
    if (cssW !== lastCssW || cssH !== lastCssH || pr !== lastPr) {
      lastCssW = cssW;
      lastCssH = cssH;
      lastPr = pr;
      renderer.setPixelRatio(pr);
      renderer.setSize(Math.max(1, cssW), Math.max(1, cssH), false);
    }

    const sideView = shot === 'tv_oval' || shot === 'ice_level' || shot === 'photofinish';
    for (const chunk of wallChunks) {
      if (!sideView) {
        chunk.mesh.visible = true;
      } else {
        const dot = chunk.ox * (cam.ex - chunk.midX) + chunk.oy * (cam.ey - chunk.midY);
        chunk.mesh.visible = dot <= 0;
      }
    }

    camera.matrixWorld.fromArray(sceneCameraWorldMatrix(cam));
    camera.matrixWorldInverse.fromArray(sceneViewMatrix(cam));
    camera.projectionMatrix.fromArray(
      sceneProjectionMatrix(cam, cssW, cssH, WORLD3D.near, WORLD3D.far)
    );
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, cssW, cssH);
    renderer.setScissorTest(false);
    renderer.autoClear = true;
    renderer.render(scene, camera);

    let skaters: UnifiedSkaterResult | undefined;
    if (skaterRender && skaterPass) {
      skaters = skaterPass.render(skaterRender.frame, cssW, cssH, skaterRender.opacities);
    }
    return { ok: !renderer.getContext().isContextLost(), skaters };
  };

  const setTier = (tier: WorldQualityTier) => {
    currentTier = tier;
    scene.environment = tier.env ? envTexture : null;
    if (mastPoles) mastPoles.visible = tier.masts;
    if (mastHeads) mastHeads.visible = tier.masts;
  };

  const dispose = () => {
    canvas.removeEventListener('webglcontextrestored', onRestored);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    skaterPass?.dispose();
    skaterPass = null;
    clearScene();
    renderer.dispose();
    renderer.forceContextLoss();
  };

  return {
    setSkaterMesh,
    build,
    render,
    setTier,
    dispose,
    get contextLost() {
      return contextLost || context.isContextLost();
    },
  };
}
