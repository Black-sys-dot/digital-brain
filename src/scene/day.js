// Day and night by the clock on the wall: a sky around the island, and how strong the sun is.
import * as THREE from 'three';

const ramp = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
/** sun: 0 at night to 1 by day. gold: how much of a sunrise or sunset it is. */
export function daylight(hour) {
  const sun = ramp(5.4, 7.6, hour) * (1 - ramp(17.2, 19.2, hour));
  return { sun, gold: Math.max(ramp(5.2, 6.3, hour) * (1 - ramp(6.8, 8.6, hour)), ramp(16, 17.6, hour) * (1 - ramp(18.6, 19.4, hour))) };
}
export const hourNow = (d = new Date()) => d.getHours() + d.getMinutes() / 60;
export const SUN = new THREE.Vector3(16, 24, 15).normalize();

/** Clouds never change, so they are painted once into a small cube map, like the nebula. */
function paintClouds(renderer) {
  const scene = new THREE.Scene(), mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d;
      float h(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
      float n(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
      void main(){ vec3 p=normalize(d); vec3 q=vec3(p.x,p.y*3.2,p.z)*2.6; float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*n(q); q=q*2.05+4.3; a*=.5; }
        float c=smoothstep(.5,.82,s)*smoothstep(-.5,-.05,p.y)*(1.-smoothstep(.45,.95,p.y)*.6); gl_FragColor=vec4(vec3(c),1.); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), mat));
  const target = new THREE.WebGLCubeRenderTarget(512, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(0.1, 50, target).update(renderer, scene); mat.dispose();
  return target.texture;
}

export function createDay(renderer) {
  const u = { clouds: { value: null }, sun: { value: 0 }, gold: { value: 0 }, show: { value: 0 }, dir: { value: SUN } };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, uniforms: u,
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform samplerCube clouds; uniform float sun,gold,show; uniform vec3 dir; varying vec3 d;
      void main(){ vec3 p=normalize(d); float up=max(smoothstep(-.1,.75,p.y),smoothstep(-.05,-.8,p.y)*.75), to=max(dot(p,dir),0.), side=.5+.5*dot(normalize(p.xz+1e-4),normalize(dir.xz));
        vec3 day=mix(vec3(.16,.37,.62),vec3(.02,.1,.32),up), dusk=mix(mix(vec3(.42,.2,.3),vec3(.95,.42,.16),side),vec3(.07,.09,.26),smoothstep(-.3,.5,p.y));
        vec3 c=mix(day,dusk,gold); float k=textureCube(clouds,vec3(-p.x,p.y,p.z)).r;
        c=mix(c,mix(vec3(.5,.6,.72),vec3(.9,.45,.32),gold),k*.6);
        c+=mix(vec3(.5,.42,.3),vec3(.7,.3,.1),gold)*(pow(to,14.)*.35+pow(to,160.)*.8); c+=vec3(3.2,2.7,1.9)*smoothstep(.9988,.9993,to);
        gl_FragColor=vec4(c,show*max(sun,gold*.75)); }`,
  }));
  dome.renderOrder = -10; dome.frustumCulled = false; dome.visible = false;
  let mode = 'clock', aim = daylight(hourNow()), next = 0, first = true;
  return {
    dome, u,
    /** Where the light is heading, so the lamps switch once instead of flickering on the way. */
    get aimSun() { return aim.sun; },
    set mode(v) { mode = v; next = 0; },
    /** Returns true while the light is still changing. inSpace: looking at the whole map, where it is always dark. */
    update(dt, now, camera, inSpace) {
      if (now > next) { next = now + 20000; aim = mode === 'day' ? { sun: 1, gold: 0 } : mode === 'night' ? { sun: 0, gold: 0 } : daylight(hourNow()); }
      const k = first ? 1 : 1 - Math.exp(-dt * 1.6), show = inSpace ? 0 : 1; first = false;
      u.sun.value += (aim.sun - u.sun.value) * k; u.gold.value += (aim.gold - u.gold.value) * k; u.show.value += (show - u.show.value) * (1 - Math.exp(-dt * 1.8));
      const seen = u.show.value * Math.max(u.sun.value, u.gold.value); dome.visible = seen > 0.004;
      if (dome.visible) { if (!u.clouds.value) u.clouds.value = paintClouds(renderer); dome.position.copy(camera.position); }
      return Math.abs(aim.sun - u.sun.value) + Math.abs(show - u.show.value) > 0.01;
    },
  };
}
