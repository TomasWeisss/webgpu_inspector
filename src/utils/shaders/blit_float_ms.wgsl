var<private> posTex:array<vec4f, 3> = array<vec4f, 3>(
  vec4f(-1.0, 1.0, 0.0, 0.0),
  vec4f(3.0, 1.0, 2.0, 0.0),
  vec4f(-1.0, -3.0, 0.0, 2.0));
struct VertexOutput {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f
};
@vertex
fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
  var output: VertexOutput;
  output.uv = posTex[vertexIndex].zw;
  output.position = vec4f(posTex[vertexIndex].xy, 0.0, 1.0);
  return output;;
}
@group(0) @binding(0) var texSampler: sampler;
@group(0) @binding(1) var texture: texture_multisampled_2d<f32>;
struct Display {
  exposure: f32,
  channels: f32,
  numChannels: f32,
  minRange: f32,
  maxRange: f32,
  _pad1: f32,
  _pad2: f32,
  _pad3: f32
};
@group(1) @binding(0) var<uniform> display: Display; 
@fragment
fn fragmentMain(input: VertexOutput) -> @location(0) vec4f {
  var coords = vec2i(input.uv * vec2f(textureDimensions(texture)));
  var color = textureLoad(texture, coords, 0);
  if (display.numChannels == 1.0) {
    if (display.minRange != display.maxRange) {
      if (color.r < display.minRange) {
        color = vec4f(0.0, 0.0, 0.0, color.a);
      } else if (color.r > display.maxRange) {
        color = vec4f(1.0, 1.0, 1.0, color.a);
      } else {
        color = vec4f((color.r - display.minRange) / (display.maxRange - display.minRange), 0.0, 0.0, color.a);
      }
    }
    color = vec4f(color.r, color.r, color.r, 1.0);
  } else if (display.numChannels == 2.0) {
    color = vec4f(color.r, color.g, 0.0, 1.0);
  }
  if (display.channels == 1.0) { // R
    var rgb = color.rgb * display.exposure;
    return vec4f(rgb.r, 0.0, 0.0, color.a);
  } else if (display.channels == 2.0) { // G
    var rgb = color.rgb * display.exposure;
    return vec4f(0.0, rgb.g, 0.0, color.a);
  } else if (display.channels == 3.0) { // B
    var rgb = color.rgb * display.exposure;
    return vec4f(0.0, 0.0, rgb.b, color.a);
  } else if (display.channels == 4.0) { // A
    var a = color.a * display.exposure;
    return vec4f(a, a, a, color.a);
  } else if (display.channels == 5.0) { // Luminance
    var luminance = dot(color.rgb, vec3f(0.2126, 0.7152, 0.0722));
    var rgb = vec3f(luminance) * display.exposure;
    return vec4f(rgb, color.a);
  }

  // RGB
  var rgb = color.rgb * display.exposure;
  return vec4f(rgb, color.a);
}
