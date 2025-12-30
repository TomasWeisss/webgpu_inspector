 var<private> posTex:array<vec4f, 3> = array<vec4f, 3>(
   vec4f(-1.0, 1.0, 0.0, 0.0),
   vec4f(3.0, 1.0, 2.0, 0.0),
   vec4f(-1.0, -3.0, 0.0, 2.0));
 struct VertexOutput {
   @builtin(position) position: vec4<f32>,
   @location(0) uv : vec2<f32>
 };
 @vertex
 fn vertexMain(@builtin(vertex_index) vertexIndex: u32) -> VertexOutput {
   var output: VertexOutput;
   output.uv = posTex[vertexIndex].zw;
   output.position = vec4f(posTex[vertexIndex].xy, 0.0, 1.0);
   return output;;
 }
 
 @binding(0) @group(0) var depth: texture_depth_multisampled_2d;
 @fragment
 fn fragmentMain(input: VertexOutput) -> @location(0) vec4<f32> {
   var depthSize = textureDimensions(depth);
   var coords = vec2<i32>(i32(f32(depthSize.x) * input.uv.x),
                          i32(f32(depthSize.y) * input.uv.y));
   var d = textureLoad(depth, coords, 0);
   return vec4<f32>(d, 0.0, 0.0, 1.0);
 }
