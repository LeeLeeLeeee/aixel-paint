import {expect,it} from 'vitest'
import {area,propHeight} from '../src/core/resize'

it('keeps a single pixel line on a 3:1 reduction',()=>{
  expect([...area(new Uint8Array([255,0,0,255, 0,128,0,0, 0,0,255,0]),3,1,1,1)]).toEqual([255,0,0,85])
})
it('fractional coverage crosses the middle pixel',()=>{
  expect([...area(new Uint8Array([255,0,0,255, 0,0,0,255, 0,0,255,255]),3,1,2,1)]).toEqual([170,0,0,255,0,0,170,255])
})

it('fits only wide prop drafts to the eight-tile limit',()=>{
  const wide = {width:1536,height:1024}
  expect(propHeight(wide,384,64)).toBe(341)
  expect(propHeight(wide,384,32)).toBe(170)
  expect(propHeight(wide,300,64)).toBe(300)
  expect(propHeight({width:768,height:768},384,64)).toBe(384)
})
