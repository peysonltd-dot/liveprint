import {place} from './geometry.js';
self.onmessage=({data:{asset,zone,scale,occupied,angles}})=>{
  self.postMessage(place(asset,zone,scale,occupied,angles));
};
