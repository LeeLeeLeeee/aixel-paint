import {expect,it} from 'vitest'
import {area,propHeight,characterHeight} from '../src/core/resize'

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

it('starts a new character at the game reference height within the output limits',()=>{
  expect(characterHeight(48,false,540)).toBe(48)
  expect(characterHeight(60.8,false,540)).toBe(61)
  // Seen from above, the body is two thirds of the frame.
  expect(characterHeight(48,true,540)).toBe(72)
  expect(characterHeight(0.4,false,540)).toBe(1)
  expect(characterHeight(1080,true,900)).toBe(900)
  expect(characterHeight(undefined,true,900)).toBe(576)
  expect(characterHeight(undefined,false,540)).toBe(384)
})
