import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";

// Vite exposes each illustration as a URL. Node only needs a stand-in for that URL.
const assets=registerHooks({load(url,context,next) {
  if(url.includes("/assets/corsa/") && url.endsWith(".png")) {
    return {format:"module",shortCircuit:true,source:'export default "vehicle.png"'};
  }
  return next(url,context);
}});
const {CorsaVehiclePanel}=await import("../src/presentation/components/contracts/corsa-vehicle-panel");
const {Views}=await import("../src/presentation/components/contracts/corsa-report/views");
const {corsaStyles}=await import("../src/presentation/components/contracts/corsa-styles");
const printing=await import("../src/presentation/components/contracts/corsa-report/print");
assets.deregister();

test("the automatic option remains selected without vehicle metadata until the operator clears it",()=>{
  const html=(styleId:string)=>renderToStaticMarkup(createElement(CorsaVehiclePanel,{
    bookingId:"qa",styleId,disabled:false,canManage:false,onChange:()=>{}
  }));
  assert.match(html("auto-v1"),/<option [^>]*value="auto-v1"[^>]*selected=""/);
  assert.match(html("none"),/<option [^>]*value="none"[^>]*selected=""/);
  assert.doesNotMatch(html("none"),/value="auto-v1"/);
});

test("front and rear roof and shoulder curves are mirrored for every body style",()=>{
  for (const styleId of Object.keys(corsaStyles)) {
    const html=renderToStaticMarkup(createElement(Views,{styleId,marks:[]}));
    const outlines=[...html.matchAll(/<path d="M([^"]+?) 83 V64 Q([^"]+?)Z"/g)];
    assert.equal(outlines.length,2,styleId);
    for(const outline of outlines) {
      const n=outline[2].match(/[\d.]+/g)!.map(Number);
      // Each pair of quadratic control points reflects across x = 80.
      for (const [left,right] of [[0,17],[6,11]]) {
        assert.equal(n[left]+n[right],160,styleId);
        assert.equal(n[left+1],n[right+1],styleId);
      }
    }
  }
});

test("the print frame survives a long preview and closes once after print or cancellation",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const target=new EventTarget();
  let closed=0;
  printing.watchPrintEnd(target,()=>{closed++});
  t.mock.timers.tick(180000);
  assert.equal(closed,0);
  target.dispatchEvent(new Event("afterprint"));
  target.dispatchEvent(new Event("pagehide"));
  t.mock.timers.tick(1500);
  assert.equal(closed,1);
});
