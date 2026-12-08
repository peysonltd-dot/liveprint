const epsilon = 0.00001;
export function polygon(asset, item) {
  const rad = item.angle * Math.PI / 180;
  const c = Math.cos(rad) * item.scale, s = Math.sin(rad) * item.scale;
  return asset.hull.map(([x,y]) => [item.x + c*x - s*y, item.y + s*x + c*y]);
}
const boxCache=new WeakMap();
function extents(p) {
  let box=boxCache.get(p);
  if(box) return box;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const [x,y] of p) {
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  box=[left,top,right,bottom];boxCache.set(p,box);return box;
}
const cross = (a,b,c) => (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]);
function separate(p,q) {
  for (let i=0; i<p.length; i++) {
    const a=p[i], b=p[(i+1)%p.length];
    const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (length>epsilon && q.every(v=>cross(a,b,v)<=epsilon*length)) return true;
  }
  return false;
}
export function overlap(p,q) {
  const [x,y,r,b]=extents(p), [xx,yy,rr,bb]=extents(q);
  if(r<=xx+epsilon || rr<=x+epsilon || b<=yy+epsilon || bb<=y+epsilon) return false;
  return !separate(p,q) && !separate(q,p);
}
function within(p,z) {
  return p.every(([x,y])=>x>=-epsilon && y>=-epsilon && x<=z.w+epsilon && y<=z.h+epsilon);
}
export function validItem(item,z,assets,min,others) {
  const asset=assets.get(item?.id);
  if (!asset || ![item.x,item.y,item.angle,item.scale].every(Number.isFinite) ||
      item.scale<min || Math.abs(item.angle)>360 || item.scale>1e5) return false;
  const p=polygon(asset,item);
  return within(p,z) && others.every(q=>!overlap(p,q));
}
export function clampPosition(item,z,asset) {
  const [l,t,r,b]=extents(polygon(asset,{...item,x:0,y:0}));
  if(r-l>z.w+epsilon || b-t>z.h+epsilon) return null;
  return {...item,x:Math.max(-l,Math.min(z.w-r,item.x)),y:Math.max(-t,Math.min(z.h-b,item.y))};
}
function hull(points) {
  points.sort((a,b)=>a[0]-b[0] || a[1]-b[1]);
  function chain(list) {
    const q=[];
    for (const v of list) {
      while(q.length>=2 && cross(q.at(-2),q.at(-1),v)<=epsilon) q.pop();
      q.push(v);
    }
    q.pop();return q;
  }
  return chain(points).concat(chain(points.reverse()));
}
function intersection(a,b,c,d) {
  const den=cross([0,0],[b[0]-a[0],b[1]-a[1]],[d[0]-c[0],d[1]-c[1]]);
  if(Math.abs(den)<epsilon) return null;
  const t=cross(a,c,d)/den, u=-cross(a,b,c)/den;
  if(t < -epsilon || t>1+epsilon || u < -epsilon || u>1+epsilon) return null;
  return [a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])];
}
const angles=[0,90,...Array.from({length:17},(_,i)=>(i+1)*10),...Array.from({length:180},(_,i)=>i)];
export function orientations(asset,z,scale) {
  return [...new Set(angles)].filter(angle=>clampPosition({angle,x:0,y:0,scale},z,asset));
}
// At a fixed angle a legal placement can be found at a corner of the feasible
// region. Obstacles in centre coordinates are Minkowski differences of hulls.
export function place(asset,z,scale,occupied,choices) {
  // Try common orientations cheaply before searching exact contact points.
  // This keeps insertion responsive even on a densely decorated towel.
  const extentList=occupied.map(extents);
  for(const angle of choices.slice(0,10)) {
    const item={id:asset.id,x:0,y:0,scale,angle}, shape=polygon(asset,item);
    const [l,t,r,b]=extents(shape);
    const xs=[-l,z.w-r],ys=[-t,z.h-b];
    for(const [left,top,right,bottom] of extentList) {
      if(right-l<=z.w-r+epsilon) xs.push(right-l);
      if(bottom-t<=z.h-b+epsilon) ys.push(bottom-t);
      if(left-r>=-l-epsilon) xs.push(left-r);
      if(top-b>=-t-epsilon) ys.push(top-b);
    }
    const candidatesY=[...new Set(ys)].sort((a,b)=>a-b);
    const candidatesX=[...new Set(xs)].sort((a,b)=>a-b);
    if(!occupied.length) return {...item,x:(z.w-l-r)/2,y:(z.h-t-b)/2};
    for(const y of candidatesY) for(const x of candidatesX) {
      if(extentList.some(([left,top,right,bottom])=>
        x+r>left+epsilon && x+l<right-epsilon && y+b>top+epsilon && y+t<bottom-epsilon)) continue;
      return {...item,x,y};
    }
  }
  for(const angle of choices) {
    const item={id:asset.id,x:0,y:0,scale,angle}, shape=polygon(asset,item);
    const [l,t,r,b]=extents(shape);
    const bounds=[[-l,-t],[z.w-r,-t],[z.w-r,z.h-b],[-l,z.h-b]];
    const fits=([x,y])=>{
      if (x < -l-epsilon || x > z.w-r+epsilon || y < -t-epsilon || y > z.h-b+epsilon) return false;
      const p=shape.map(v=>[v[0]+x,v[1]+y]);
      return occupied.every(q=>!overlap(p,q));
    };
    const preferred=occupied.length ? [] : [[(z.w-l-r)/2,(z.h-t-b)/2]];
    let at=[...preferred,...bounds].find(fits);
    if(at) return {...item,x:at[0],y:at[1]};
    const regions=[bounds];
    for (const other of occupied) {
      const forbidden=hull(other.flatMap(v=>shape.map(w=>[v[0]-w[0],v[1]-w[1]])));
      at=forbidden.find(fits);
      if(at) return {...item,x:at[0],y:at[1]};
      for(const region of regions) {
        for(let i=0;i<region.length;i++) for(let j=0;j<forbidden.length;j++) {
          const pt=intersection(region[i],region[(i+1)%region.length],forbidden[j],forbidden[(j+1)%forbidden.length]);
          if(pt && fits(pt)) return {...item,x:pt[0],y:pt[1]};
        }
      }
      regions.push(forbidden);
    }
  }
  return null;
}
export function validateDesign(design,catalog,assets) {
  if(design?.revision!==catalog.revision || !Array.isArray(design.A) || !Array.isArray(design.B)
    || !(design.A.length+design.B.length)) return false;
  for(const side of ['A','B']) {
    const prior=[];
    for(const item of design[side]) {
      if(!validItem(item,catalog.zones[side],assets,catalog.minimumScale,prior)) return false;
      prior.push(polygon(assets.get(item.id),item));
    }
  }
  return true;
}
