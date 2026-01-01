import { TextureFormatInfo } from "./texture_format_info.js";
import blitShared from "./shaders/blit_shared.wgsl"
import blitFragFloat from "./shaders/blit_frag_float.wgsl";
import blitFragUInt from "./shaders/blit_frag_uint.wgsl";
import blit3dShader from "./shaders/blit_float_3d.wgsl";
import multisampleBlitShader from "./shaders/blit_float_ms.wgsl";
import depthToFloatShader from "./shaders/depth_to_float.wgsl";
import depthToFloatMultisampleShader from "./shaders/depth_to_float_ms.wgsl";

export class TextureUtils {
  constructor(device) {
    this.device = device;
    this.blitFloatShaderModule = createModule("BlitFloat", blitShared + blitFragFloat);
    this.blitUIntShaderModule = createModule("BlitUInt", blitShared + blitFragUInt);
    this.blit3dShaderModule = device.createShaderModule({ code: blit3dShader });
    this.multisampleBlitShaderModule = device.createShaderModule({ code: multisampleBlitShader });
    this.depthToFloatShaderModule = device.createShaderModule({ code: depthToFloatShader });
    this.depthToFloatMultisampleShaderModule = device.createShaderModule({ code: depthToFloatMultisampleShader });
    this.blitPipelines = {};
    this.blitDepthPipelines = {};
    this.bindGroupLayouts = new Map();
    this.pipelineLayouts = new Map();
    this.depthToFloatPipeline = null;
    this.depthToFloatMSPipeline = null;

    this.pointSampler = device.createSampler({
        magFilter: 'nearest',
        minFilter: 'nearest',
    });

    this.displayUniformBuffer = device.createBuffer({
      size: 4 * 8,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    this.displayBingGroupLayout = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.FRAGMENT,
          buffer: {
            type: "uniform"
          }
        }
      ]
    });

    this.displayBindGroup = device.createBindGroup({
      layout: this.displayBingGroupLayout,
      entries: [
        {
          binding: 0,
          resource: { buffer: this.displayUniformBuffer }
        }
      ]
    });
  }

  copyDepthTexture(src, format, commandEncoder) {
    const width = src.width;
    const height = src.height;
    const depthOrArrayLayers = src.depthOrArrayLayers;
    const usage = src.usage | GPUTextureUsage.RENDER_TARGET | GPUTextureUsage.COPY_SRC;
    const size = [width, height, depthOrArrayLayers];
    format = format || "r32float";

    const dst = this.device.createTexture({ format, size, usage });

    for (let i = 0; i < depthOrArrayLayers; ++i) {
      const srcView = src.createView({ dimension: "2d", aspect: "depth-only", baseArrayLayer: i, arrayLayerCount: 1 });
      const dstView = dst.createView({ dimension: "2d", baseArrayLayer: i, arrayLayerCount: 1 });
      this.convertDepthToFloat(srcView, src.sampleCount, dstView, format, commandEncoder);
    }
    
    return dst;
  }

  copyMultisampledTexture(src) {
    const width = src.width;
    const height = src.height;
    const format = src.format;
    const usage = src.usage | GPUTextureUsage.RENDER_TARGET | GPUTextureUsage.COPY_SRC;
    const size = [width, height, 1]
    const dst = this.device.createTexture({ format, size, usage });

    this.blitTexture(src.createView(), src.format, src.sampleCount, dst.createView(), format);

    return dst;
  }

  getFormatSampleType(format) {
    if (format.includes('uint')) return "uint";
    // if (format.includes('sint')) return 'sint';
    
    return "unfilterable-float";
  }
  
  blitTexture(srcView, srcFormat, sampleCount, dstView, dstFormat, display, dimension, layer) {
    layer ??= 0;
    dimension ??= "2d";

    const sampleType = this.getFormatSampleType(srcFormat);
    const bgLayoutKey = `${sampleType}#${sampleCount}#${dimension}`;

    if (!this.bindGroupLayouts.has(bgLayoutKey)) {
      const bindGroupLayout = this.device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.FRAGMENT,
            sampler: {
              type: "non-filtering"
            }
          },
          {
            binding: 1,
            visibility: GPUShaderStage.FRAGMENT,
            texture: {
              viewDimension: dimension,
              sampleType: sampleType,
              multisampled: sampleCount > 1
            }
          }
        ]
      });
      this.bindGroupLayouts.set(bgLayoutKey, bindGroupLayout);

      const pipelineLayout = this.device.createPipelineLayout({
        bindGroupLayouts: [bindGroupLayout, this.displayBingGroupLayout]
      });
      this.pipelineLayouts.set(bgLayoutKey, pipelineLayout);
    }

    const formatInfo = TextureFormatInfo[srcFormat];
    const numChannels = formatInfo?.channels ?? 4;

    const bindGroupLayout = this.bindGroupLayouts.get(bgLayoutKey);
    const pipelineLayout = this.pipelineLayouts.get(bgLayoutKey);

    const pipelineKey = `${dstFormat}#${sampleType}#${sampleCount}#${dimension}`;
    let pipeline = this.blitPipelines[pipelineKey];
    if (!pipeline) {
      // if (sampleType === "unfilterable-float") {
      const module = sampleType === "uint" ? this.blitUIntShaderModule : sampleCount > 1 ? this.multisampleBlitShaderModule : dimension === "3d" ? this.blit3dShaderModule : this.blitFloatShaderModule;
      // }

      pipeline = this.device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: {
          module,
          entryPoint: 'vertexMain',
        },
        fragment: {
          module: module,
          entryPoint: 'fragmentMain',
          targets: [ { format: dstFormat } ],
        },
        primitive: {
          topology: 'triangle-list',
        },
      });
      this.blitPipelines[pipelineKey] = pipeline;
    }

    const bindGroup = this.device.createBindGroup({
      layout: bindGroupLayout,
      entries: [
        { binding: 0, resource: this.pointSampler },
        { binding: 1, resource: srcView }
      ],
    });
    
    const commandEncoder = this.device.createCommandEncoder();

    const passDesc = {
      colorAttachments: [{
        view: dstView,
        loadOp: 'clear',
        storeOp: 'store'
      }]
    };

    if (display) {
      this.device.queue.writeBuffer(this.displayUniformBuffer, 0,
        new Float32Array([display.exposure, display.channels, numChannels, display.minRange, display.maxRange, layer, 0, 0]));
    } else {
      this.device.queue.writeBuffer(this.displayUniformBuffer, 0,
        new Float32Array([1, 0, numChannels, 0, 1, layer, 0, 0]));
    }

    const passEncoder = commandEncoder.beginRenderPass(passDesc);
    passEncoder.setPipeline(pipeline);
    passEncoder.setBindGroup(0, bindGroup);
    passEncoder.setBindGroup(1, this.displayBindGroup);
    passEncoder.draw(3);
    passEncoder.end();
    this.device.queue.submit([commandEncoder.finish()]);
  }

  convertDepthToFloat(fromTextureView, sampleCount, toTextureView, dstFormat, commandEncoder) {
    if (sampleCount > 1) {
      if (!this.depthToFloatMSPipeline) {
        this.device.pushErrorScope('validation');
  
        this.depthToFloatBindGroupMSLayout = this.device.createBindGroupLayout({
          entries: [
            {
              binding: 0,
              visibility: GPUShaderStage.FRAGMENT,
              texture: { sampleType: "depth", multisampled: true },
            }
          ]
        });
  
        const pipelineLayout = this.device.createPipelineLayout({
          bindGroupLayouts: [this.depthToFloatBindGroupMSLayout]
        });
  
        const module = this.depthToFloatMultisampleShaderModule;
        this.depthToFloatMSPipeline = this.device.createRenderPipeline({
          layout: pipelineLayout,
          vertex: {
            module,
            entryPoint: 'vertexMain',
          },
          fragment: {
            module: module,
            entryPoint: 'fragmentMain',
            targets: [ { format: dstFormat } ],
          },
          primitive: {
            topology: 'triangle-list',
          },
        });
  
        this.device.popErrorScope().then((result) => {
          if (result) {
            console.error(result.message);
          }
        });
      }
    } else if (!this.depthToFloatPipeline) {
      this.device.pushErrorScope('validation');

      this.depthToFloatBindGroupLayout = this.device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.FRAGMENT,
            texture: { sampleType: "depth" },
          }
        ]
      });

      const pipelineLayout = this.device.createPipelineLayout({
        bindGroupLayouts: [this.depthToFloatBindGroupLayout]
      });

      const module = this.depthToFloatShaderModule;
      this.depthToFloatPipeline = this.device.createRenderPipeline({
        layout: pipelineLayout,
        vertex: {
          module,
          entryPoint: 'vertexMain',
        },
        fragment: {
          module: module,
          entryPoint: 'fragmentMain',
          targets: [ { format: dstFormat } ],
        },
        primitive: {
          topology: 'triangle-list',
        },
      });

      this.device.popErrorScope().then((result) => {
        if (result) {
          console.error(result.message);
        }
      });
    }

    this.device.pushErrorScope('validation');

    const bindGroup = this.device.createBindGroup({
      layout: sampleCount > 1 ? this.depthToFloatBindGroupMSLayout : this.depthToFloatBindGroupLayout,
      entries: [ { binding: 0, resource: fromTextureView } ],
    });

    const doSubmit = !commandEncoder;

    commandEncoder ??= this.device.createCommandEncoder();
    const passEncoder = commandEncoder.beginRenderPass({
      colorAttachments: [{
        view: toTextureView,
        loadOp: 'clear',
        storeOp: 'store',
        clearColor: { r: 0, g: 0, b: 0, a: 0 }
      }]
    });

    passEncoder.setPipeline(sampleCount > 1 ? this.depthToFloatMSPipeline : this.depthToFloatPipeline);
    passEncoder.setBindGroup(0, bindGroup);
    passEncoder.draw(3);
    passEncoder.end();

    if (doSubmit) {
      this.device.queue.submit([commandEncoder.finish()]);
    }

    this.device.popErrorScope().then((result) => {
      if (result) {
        console.error(result.message);
      }
    });
  }
}
