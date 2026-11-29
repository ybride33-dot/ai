// Arena construction: merged geometry, lighting, sky, hologram, dust.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAP } from '../shared/map.js';
import { TEX, buildEnvMap, signTexture } from './textures.js';

const TILE = 2.6;

function scaleBoxUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = dims[f];
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, (uv.getX(idx) * su) / TILE, (uv.getY(idx) * sv) / TILE);
    }
  }
  uv.needsUpdate = true;
}

function cloneTex(t, rx = 1, ry = 1) {
  if (!t) return null;
  const c = t.clone();
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

function standard(spec, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: cloneTex(spec.map, opts.rx ?? 1, opts.ry ?? 1),
    normalMap: spec.normal ? cloneTex(spec.normal, opts.rx ?? 1, opts.ry ?? 1) : null,
    roughnessMap: spec.rough ? cloneTex(spec.rough, opts.rx ?? 1, opts.ry ?? 1) : null,
    metalness: spec.metalness ?? 0.2,
    roughness: spec.roughness ?? 0.8,
    envMapIntensity: opts.envMapIntensity ?? 0.55,
    color: opts.color ?? 0xffffff,
    normalScale: new THREE.Vector2(spec.normalScale ?? 0.8, spec.normalScale ?? 0.8),
    side: opts.side ?? THREE.FrontSide,
  });
  return mat;
}

export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.time = 0;
    this.neonMeshes = [];
    this.flickerLights = [];
    this.build();
  }

  build() {
    const scene = this.scene;
    const envMap = buildEnvMap(this.renderer);
    scene.environment = envMap;
    scene.fog = new THREE.FogExp2(0x0d1a26, 0.017);
    scene.background = new THREE.Color(0x070d14);

    this.buildSky();
    this.buildLights(envMap);
    this.buildShell();
    this.buildFloor(envMap);
    this.buildDecor();
    this.buildDust();
    this.buildBeacon();
  }

  // -------------------------------------------------------------------------
  buildSky() {
    const skyGeo = new THREE.SphereGeometry(260, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x050a16) },
        midColor: { value: new THREE.Color(0x102638) },
        horizonColor: { value: new THREE.Color(0x223742) },
        sunColor: { value: new THREE.Color(0xff7a3c) },
        sunDir: { value: new THREE.Vector3(0.55, 0.08, -0.83).normalize() },
      },
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vWorld;
        uniform vec3 topColor, midColor, horizonColor, sunColor, sunDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 dir = normalize(vWorld);
          float h = clamp(dir.y * 1.35, -0.1, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.35, h));
          col = mix(col, topColor, smoothstep(0.25, 0.95, h));
          float sun = pow(max(dot(dir, sunDir), 0.0), 9.0);
          col += sunColor * sun * 0.42;
          float glow = pow(max(dot(dir, sunDir), 0.0), 2.4);
          col += sunColor * glow * 0.085;
          // sparse stars
          vec2 sp = floor(dir.xz * 260.0 + dir.y * 160.0);
          float s = step(0.9985, hash(sp)) * smoothstep(0.25, 0.7, dir.y);
          col += vec3(0.7, 0.8, 1.0) * s * 0.55;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(skyGeo, skyMat);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  buildLights(envMap) {
    const hemi = new THREE.HemisphereLight(0x9dc2e4, 0x38291c, 2.1);
    this.scene.add(hemi);

    const moon = new THREE.DirectionalLight(0xbcd8ff, 3.4);
    moon.position.set(26, 38, -30);
    moon.castShadow = true;
    moon.shadow.mapSize.set(2048, 2048);
    const s = 34;
    moon.shadow.camera.left = -s;
    moon.shadow.camera.right = s;
    moon.shadow.camera.top = s;
    moon.shadow.camera.bottom = -s;
    moon.shadow.camera.near = 1;
    moon.shadow.camera.far = 110;
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.035;
    moon.target.position.set(0, 0, 0);
    this.scene.add(moon, moon.target);
    this.moon = moon;

    const rim = new THREE.DirectionalLight(0xffa06a, 1.15);
    rim.position.set(-30, 14, 26);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0x5aa6d2, 1.35);
    fill.position.set(10, 22, 32);
    this.scene.add(fill);

    // accent point lights (budget: 8)
    const sorted = [...MAP.lights].sort((a, b) => b.intensity - a.intensity).slice(0, 8);
    for (const l of sorted) {
      const pl = new THREE.PointLight(l.color, l.intensity * 34, l.distance * 1.75, 2);
      pl.position.set(l.x, l.y, l.z);
      this.scene.add(pl);
      this.flickerLights.push({ light: pl, base: pl.intensity, phase: Math.random() * 10 });
    }
  }

  buildShell() {
    const groups = new Map();
    const matFor = (mat) => {
      switch (mat) {
        case 'wall': return { spec: TEX.wall(), roughness: 0.95, metalness: 0.04, envMapIntensity: 0.35, rx: 1, ry: 1 };
        case 'concrete': return { spec: TEX.wall(), roughness: 0.93, metalness: 0.05, envMapIntensity: 0.35, color: 0xb9bdc2 };
        case 'panel': return { spec: TEX.panel(), roughness: 0.6, metalness: 0.6, envMapIntensity: 0.8 };
        case 'metal': return { spec: TEX.metalFloor(), roughness: 0.55, metalness: 0.65, envMapIntensity: 0.9 };
        case 'barrier': return { spec: TEX.barrier(), roughness: 0.9, metalness: 0.05, envMapIntensity: 0.4 };
        case 'container_orange': return { spec: TEX.containerOrange(), roughness: 0.7, metalness: 0.45, envMapIntensity: 0.7 };
        case 'container_teal': return { spec: TEX.containerTeal(), roughness: 0.7, metalness: 0.45, envMapIntensity: 0.7 };
        case 'container_rust': return { spec: TEX.containerRust(), roughness: 0.78, metalness: 0.35, envMapIntensity: 0.6 };
        case 'crate': return { spec: TEX.crate(), roughness: 0.85, metalness: 0.12, envMapIntensity: 0.5 };
        case 'metalcrate': return { spec: TEX.crate(), roughness: 0.6, metalness: 0.55, envMapIntensity: 0.8, color: 0x8fa3b5 };
        default: return { spec: TEX.wall(), roughness: 0.9, metalness: 0.1, envMapIntensity: 0.4 };
      }
    };

    for (const c of MAP.colliders) {
      const geo = new THREE.BoxGeometry(c.w, c.h, c.d);
      scaleBoxUV(geo, c.w, c.h, c.d);
      geo.translate(c.x, c.y, c.z);
      const key = c.mat;
      if (!groups.has(key)) groups.set(key, { geos: [], cfg: matFor(key) });
      groups.get(key).geos.push(geo);
    }

    this.solidMeshes = [];
    for (const [key, g] of groups) {
      const cfg = g.cfg;
      const merged = mergeGeometries(g.geos, false);
      g.geos.forEach((x) => x.dispose());
      const mat = standard(cfg.spec, {
        roughness: cfg.roughness, metalness: cfg.metalness,
        envMapIntensity: cfg.envMapIntensity, color: cfg.color,
      });
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = 'solid_' + key;
      this.scene.add(mesh);
      this.solidMeshes.push(mesh);
    }
  }

  buildFloor(envMap) {
    const spec = TEX.floor();
    const mat = standard(spec, { roughness: 0.9, metalness: 0.06, envMapIntensity: 0.4 });
    mat.map.repeat.set(57 / 4.4, 57 / 4.4);
    mat.normalMap && mat.normalMap.repeat.set(57 / 4.4, 57 / 4.4);
    mat.roughnessMap && mat.roughnessMap.repeat.set(57 / 4.4, 57 / 4.4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(57, 57), mat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.floor = floor;

    // outer ground
    const outerMat = new THREE.MeshStandardMaterial({
      color: 0x11161c, roughness: 0.98, metalness: 0.05,
      map: cloneTex(TEX.floor().map, 40, 40),
    });
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), outerMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.06;
    outer.receiveShadow = true;
    this.scene.add(outer);

    // painted markings
    const paintMat = new THREE.MeshBasicMaterial({ color: 0x9a6a18, transparent: true, opacity: 0.5, depthWrite: false });
    for (const d of MAP.decor.filter((x) => x.type === 'paint')) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(d.sx, d.sz), paintMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(d.x, 0.015, d.z);
      this.scene.add(m);
    }
    const hazard = new THREE.Mesh(
      new THREE.PlaneGeometry(4.6, 1.2),
      new THREE.MeshBasicMaterial({ map: cloneTex(TEX.barrier().map, 1.6, 0.5), transparent: true, opacity: 0.55, depthWrite: false }),
    );
    hazard.rotation.x = -Math.PI / 2;
    hazard.position.set(0, 0.018, -11);
    this.scene.add(hazard);
    const hazard2 = hazard.clone();
    hazard2.position.set(0, 0.018, 11);
    this.scene.add(hazard2);
  }

  buildDecor() {
    const neonGroups = new Map();
    const toNeon = (color) => {
      if (!neonGroups.has(color)) neonGroups.set(color, []);
      return neonGroups.get(color);
    };
    const metalDecor = [];
    const railDecor = [];
    const trimDecor = [];
    const darkDecor = [];
    const skyline = [];

    const emissiveMat = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });

    for (const d of MAP.decor) {
      switch (d.type) {
        case 'neon': toNeon(d.color ?? 0x35e6ff).push(d); break;
        case 'cratetrim': trimDecor.push(d); break;
        case 'containerpost': metalDecor.push(d); break;
        case 'rail': case 'railtop': railDecor.push(d); break;
        case 'lightpole': darkDecor.push(d); break;
        case 'lamphead': toNeon(d.color ?? 0xffb066).push(d); break;
        case 'walllight': toNeon(d.color ?? 0xbfe9ff).push(d); break;
        case 'beam': darkDecor.push(d); break;
        case 'skyline': skyline.push(d); break;
        default: break;
      }
    }

    // neon / emissive strips
    for (const [color, list] of neonGroups) {
      const geos = list.map((d) => {
        const g = new THREE.BoxGeometry(d.sx, d.sy, d.sz);
        g.translate(d.x, d.y, d.z);
        return g;
      });
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), emissiveMat(color));
      geos.forEach((g) => g.dispose());
      this.scene.add(mesh);
      this.neonMeshes.push({ mesh, base: color, phase: Math.random() * 8 });
    }

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x5b6773, metalness: 0.85, roughness: 0.42, envMapIntensity: 1,
    });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x2a333c, metalness: 0.9, roughness: 0.35, envMapIntensity: 1,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x93999c, metalness: 0.8, roughness: 0.4, envMapIntensity: 0.9,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1a222b, metalness: 0.6, roughness: 0.7, envMapIntensity: 0.5,
    });

    const addMerged = (list, mat, castShadow = true) => {
      if (!list.length) return;
      const geos = list.map((d) => {
        const g = new THREE.BoxGeometry(d.sx, d.sy, d.sz);
        g.translate(d.x, d.y, d.z);
        return g;
      });
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      geos.forEach((g) => g.dispose());
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };

    addMerged(metalDecor, metalMat, true);
    addMerged(railDecor, railMat, true);
    addMerged(trimDecor, trimMat, true);
    addMerged(darkDecor, darkMat, true);

    // skyline silhouettes
    if (skyline.length) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x0a1017, roughness: 1, metalness: 0 });
      const geos = skyline.map((d) => {
        const g = new THREE.BoxGeometry(d.sx, d.sy, d.sz);
        g.translate(d.x, d.sy / 2, d.z);
        return g;
      });
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      geos.forEach((g) => g.dispose());
      this.scene.add(mesh);
      // window lights
      const winGeo = new THREE.BufferGeometry();
      const pos = [];
      for (let i = 0; i < 260; i++) {
        const ang = Math.random() * Math.PI * 2;
        const r = 58 + Math.random() * 34;
        const h = 2 + Math.random() * 22;
        pos.push(Math.cos(ang) * r, h, Math.sin(ang) * r);
      }
      winGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.windows = new THREE.Points(winGeo, new THREE.PointsMaterial({
        color: 0xffb877, size: 0.6, transparent: true, opacity: 0.55,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      }));
      this.scene.add(this.windows);
    }

    // pipes
    for (const d of MAP.decor.filter((x) => x.type === 'pipe')) {
      const len = Math.max(d.sx, d.sy, d.sz);
      const vert = d.sy >= d.sx && d.sy >= d.sz;
      const geo = new THREE.CylinderGeometry(0.11, 0.11, len, 10, 1);
      const m = new THREE.Mesh(geo, matPipe());
      m.position.set(d.x, d.y, d.z);
      m.rotation.z = Math.PI / 2;
      if (vert) m.rotation.z = 0;
      if (d.sz > d.sx) m.rotation.x = Math.PI / 2;
      m.castShadow = true;
      this.scene.add(m);
    }

    // cables (catenary tubes)
    const cableMat = new THREE.MeshBasicMaterial({ color: 0x05080a });
    for (const d of MAP.decor.filter((x) => x.type === 'cable')) {
      const alongX = d.sx > d.sz;
      const len = alongX ? d.sx : d.sz;
      const pts = [];
      const sag = 0.9;
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const off = (t - 0.5) * len;
        const y = d.y - Math.sin(t * Math.PI) * sag;
        pts.push(new THREE.Vector3(
          alongX ? d.x + off : d.x,
          y,
          alongX ? d.z : d.z + off,
        ));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.022, 4, false), cableMat);
      this.scene.add(tube);
    }

    // wall signs with generated neon text
    const signs = [
      ['DEPOT 07', '#5ee7ff', -22.82, 3.6, -4, Math.PI / 2],
      ['SECTOR 4', '#ff8a3c', 22.82, 3.4, 3, -Math.PI / 2],
      ['NO ENTRY', '#ff5a3c', 0, 3.4, 22.82, Math.PI],
    ];
    for (const [text, color, x, y, z, ry] of signs) {
      const mat = new THREE.MeshBasicMaterial({
        map: signTexture(text, color), transparent: true, toneMapped: false,
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.7), mat);
      m.position.set(x, y, z);
      m.rotation.y = ry;
      this.scene.add(m);
    }

    function matPipe() {
      return new THREE.MeshStandardMaterial({
        color: 0x2c363f, metalness: 0.9, roughness: 0.38, envMapIntensity: 1,
      });
    }
  }

  buildDust() {
    const count = 520;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 44;
      pos[i * 3 + 1] = Math.random() * 7 + 0.25;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 44;
      seed[i] = Math.random();
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.PointsMaterial({
      size: 0.022,
      map: TEX.spark(),
      color: 0xbfe0f5,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      toneMapped: false,
    });
    this.dust = new THREE.Points(geo, mat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
  }

  buildBeacon() {
    const group = new THREE.Group();
    group.position.set(0, 2.0, 0);
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 3.2, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x1ec8ee, transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
      }),
    );
    glass.position.y = 1.6;
    group.add(glass);
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 3.0, 8),
      new THREE.MeshBasicMaterial({ color: 0xaef4ff, toneMapped: false }),
    );
    core.position.y = 1.6;
    group.add(core);
    this.beaconRings = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.72 + i * 0.16, 0.016, 6, 48),
        new THREE.MeshBasicMaterial({ color: 0x6ff0ff, transparent: true, opacity: 0.7, toneMapped: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.9 + i * 0.55;
      group.add(ring);
      this.beaconRings.push(ring);
    }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: TEX.glow('110,230,255'), color: 0x35e6ff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.75, toneMapped: false,
    }));
    glow.scale.setScalar(4.4);
    glow.position.y = 1.8;
    group.add(glow);
    this.beaconGlow = glow;
    this.scene.add(group);
    this.beacon = group;
  }

  update(dt, elapsed) {
    this.time += dt;
    const t = this.time;
    if (this.dust) {
      const arr = this.dust.geometry.attributes.position.array;
      const seeds = this.dust.geometry.attributes.seed.array;
      for (let i = 0; i < arr.length / 3; i++) {
        arr[i * 3] += Math.sin(t * 0.25 + seeds[i] * 12) * dt * 0.16;
        arr[i * 3 + 1] += (0.06 + seeds[i] * 0.09) * dt;
        arr[i * 3 + 2] += Math.cos(t * 0.2 + seeds[i] * 9) * dt * 0.13;
        if (arr[i * 3 + 1] > 8.5) {
          arr[i * 3 + 1] = 0.2;
          arr[i * 3] = (Math.random() - 0.5) * 44;
          arr[i * 3 + 2] = (Math.random() - 0.5) * 44;
        }
      }
      this.dust.geometry.attributes.position.needsUpdate = true;
    }
    if (this.beacon) {
      this.beacon.rotation.y = t * 0.35;
      this.beaconRings.forEach((r, i) => {
        r.rotation.z = t * (0.5 + i * 0.35);
        r.position.y = 0.9 + i * 0.55 + Math.sin(t * 1.2 + i) * 0.08;
        r.material.opacity = 0.45 + Math.sin(t * 2 + i * 1.7) * 0.22;
      });
      this.beaconGlow.material.opacity = 0.55 + Math.sin(t * 2.4) * 0.15;
    }
    for (const f of this.flickerLights) {
      const n = Math.sin(t * 7.3 + f.phase) * 0.06 + Math.sin(t * 17.1 + f.phase * 2) * 0.03;
      f.light.intensity = f.base * (1 + n);
    }
    for (const n of this.neonMeshes) {
      if (Math.sin(t * 0.7 + n.phase) > 0.985) {
        n.mesh.material.opacity = 0.35;
        n.mesh.material.transparent = true;
      } else if (n.mesh.material.opacity !== undefined && n.mesh.material.transparent) {
        n.mesh.material.opacity = 1;
      }
    }
    if (this.windows) this.windows.material.opacity = 0.42 + Math.sin(t * 0.9) * 0.13;
  }
}
