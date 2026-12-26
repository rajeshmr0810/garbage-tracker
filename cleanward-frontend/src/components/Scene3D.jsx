import { useEffect, useRef } from "react";

/*
  Scene3D
  ───────
  A full-page ambient layer rendered on a 2D canvas using
  software 3D projection — zero dependencies.

  What it draws:
  • A slowly rotating icosphere wireframe (green tint, dimly glowing)
  • Floating debris particles orbiting the sphere
  • A subtle parallax reaction to mouse position
*/

const TAU = Math.PI * 2;

function vec3(x, y, z) { return { x, y, z }; }
function sub(a, b)     { return vec3(a.x-b.x, a.y-b.y, a.z-b.z); }
function cross(a, b)   { return vec3(a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x); }
function dot(a, b)     { return a.x*b.x + a.y*b.y + a.z*b.z; }
function len(a)        { return Math.sqrt(dot(a, a)); }
function norm(a)       { const l = len(a)||1; return vec3(a.x/l, a.y/l, a.z/l); }

function rotY(v, a) {
  return vec3(v.x*Math.cos(a)+v.z*Math.sin(a), v.y, -v.x*Math.sin(a)+v.z*Math.cos(a));
}
function rotX(v, a) {
  return vec3(v.x, v.y*Math.cos(a)-v.z*Math.sin(a), v.y*Math.sin(a)+v.z*Math.cos(a));
}

function icoVerts() {
  const t = (1 + Math.sqrt(5)) / 2;
  const raw = [
    [-1, t,0],[1,t,0],[-1,-t,0],[1,-t,0],
    [0,-1,t],[0,1,t],[0,-1,-t],[0,1,-t],
    [t,0,-1],[t,0,1],[-t,0,-1],[-t,0,1],
  ];
  return raw.map(([x,y,z])=>norm(vec3(x,y,z)));
}

function icoEdges(verts) {
  const edges = [];
  const added = new Set();
  const idxFaces = [
    [0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],
    [1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
    [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],
    [4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1],
  ];
  idxFaces.forEach(([a,b,c])=>{
    [[a,b],[b,c],[a,c]].forEach(([i,j])=>{
      const k = i<j?`${i}-${j}`:`${j}-${i}`;
      if(!added.has(k)){ added.add(k); edges.push([verts[i],verts[j]]); }
    });
  });
  return edges;
}

function project(v, cx, cy, fov) {
  const z = v.z + 2.8;
  if (z <= 0.01) return null;
  const scale = fov / z;
  return { x: cx + v.x * scale, y: cy + v.y * scale, z };
}

export default function Scene3D() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    let W, H, cx, cy;

    const resize = () => {
      W = canvas.width  = window.innerWidth;
      H = canvas.height = window.innerHeight;
      cx = W / 2; cy = H / 2;
    };
    resize();
    window.addEventListener("resize", resize);

    const baseVerts = icoVerts();
    const edges = icoEdges(baseVerts);

    // Subdivide each edge midpoint for extra detail
    const subEdges = [];
    edges.forEach(([a, b]) => {
      const mid = norm(vec3((a.x+b.x)/2, (a.y+b.y)/2, (a.z+b.z)/2));
      subEdges.push([a, mid], [mid, b]);
    });

    // Debris particles
    const debris = Array.from({ length: 60 }, () => {
      const theta = Math.random() * TAU;
      const phi   = Math.acos(2 * Math.random() - 1);
      const r     = 1.1 + Math.random() * 0.5;
      return {
        baseX: r * Math.sin(phi) * Math.cos(theta),
        baseY: r * Math.sin(phi) * Math.sin(theta),
        baseZ: r * Math.cos(phi),
        speed: (Math.random() - 0.5) * 0.0008,
        offset: Math.random() * TAU,
        size: 1.2 + Math.random() * 2.2,
        alpha: 0.3 + Math.random() * 0.5,
      };
    });

    let rotAngleY = 0;
    let rotAngleX = 0;
    let targetRX = 0, targetRY = 0;
    let mouseX = 0, mouseY = 0;

    const onMove = (e) => {
      mouseX = (e.clientX - W / 2) / W;
      mouseY = (e.clientY - H / 2) / H;
    };
    window.addEventListener("mousemove", onMove);

    // Sphere position follows mouse with lag
    let sphereCX = 0, sphereCY = 0;

    const FOV = Math.min(W, H) * 0.38;
    let raf;
    let t = 0;

    const draw = () => {
      raf = requestAnimationFrame(draw);
      t += 0.016;

      rotAngleY += 0.004;
      rotAngleX += 0.0018;
      targetRY = mouseX * 0.6;
      targetRX = mouseY * 0.4;

      // Lazy parallax shift of sphere center
      sphereCX += (mouseX * W * 0.08 - sphereCX) * 0.04;
      sphereCY += (mouseY * H * 0.08 - sphereCY) * 0.04;
      const ocx = cx + sphereCX;
      const ocy = cy + sphereCY;

      const fov = Math.min(W, H) * 0.38;

      ctx.clearRect(0, 0, W, H);

      // ── draw edges ──
      const allEdges = [...subEdges];
      allEdges.forEach(([a, b]) => {
        const ra = rotY(rotX(a, rotAngleX + targetRX), rotAngleY + targetRY);
        const rb = rotY(rotX(b, rotAngleX + targetRX), rotAngleY + targetRY);
        const pa = project(ra, ocx, ocy, fov);
        const pb = project(rb, ocx, ocy, fov);
        if (!pa || !pb) return;

        // depth-based alpha
        const avgZ = (pa.z + pb.z) / 2;
        const alpha = Math.max(0, Math.min(1, 1.6 - avgZ * 0.45));

        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.strokeStyle = `rgba(74, 222, 128, ${alpha * 0.28})`;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      });

      // ── draw vertices ──
      baseVerts.forEach((v) => {
        const rv = rotY(rotX(v, rotAngleX + targetRX), rotAngleY + targetRY);
        const p  = project(rv, ocx, ocy, fov);
        if (!p) return;
        const alpha = Math.max(0, 1.4 - p.z * 0.4);
        const r = 2.5;
        const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3);
        grd.addColorStop(0, `rgba(74,222,128,${alpha * 0.9})`);
        grd.addColorStop(1, "rgba(74,222,128,0)");
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 3, 0, TAU);
        ctx.fillStyle = grd;
        ctx.fill();
      });

      // ── debris ──
      debris.forEach((d) => {
        d.offset += d.speed + 0.001;
        const bv = vec3(d.baseX, d.baseY, d.baseZ);
        const rv = rotY(rotX(bv, rotAngleX * 0.5 + targetRX), rotAngleY * 0.7 + targetRY);
        const p  = project(rv, ocx, ocy, fov);
        if (!p) return;
        const alpha = d.alpha * Math.max(0, 1.4 - p.z * 0.4);
        const pulse = 0.7 + 0.3 * Math.sin(t * 2 + d.offset);
        ctx.beginPath();
        ctx.arc(p.x, p.y, d.size * pulse, 0, TAU);
        ctx.fillStyle = `rgba(22,163,74,${alpha})`;
        ctx.fill();
      });
    };

    draw();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: "fixed", inset: 0, zIndex: 0,
        pointerEvents: "none", opacity: 0.55,
        width: "100%", height: "100%",
      }}
    />
  );
}
