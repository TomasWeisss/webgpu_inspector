@group(0) @binding(1) var texture: texture_2d<u32>;

@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  var coords = vec2<i32>(input.uv * vec2<f32>(textureDimensions(texture)));
  var value = textureLoad(texture, coords, 0);
  var color = vec4<f32>(value) / 65535.0;

  return applyDisplayMapping(color);
}
