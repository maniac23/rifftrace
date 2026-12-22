declare module 'signalsmith-stretch' {
  export interface SignalsmithStretchNode extends AudioNode {
    inputTime: number
    addBuffers(buffers: Float32Array[], transfer?: Transferable[]): Promise<unknown>
    configure(options: Record<string, unknown>): Promise<unknown>
    latency(): Promise<number>
    setUpdateInterval(seconds: number, callback: (inputTime: number) => void): Promise<unknown>
    schedule(change: Record<string, unknown>): Promise<unknown>
  start(...args: unknown[]): Promise<unknown>
    stop(when?: number): Promise<unknown>
    dropBuffers(toSeconds?: number): Promise<unknown>
  }

  export default function SignalsmithStretch(
    context: BaseAudioContext,
    options?: AudioWorkletNodeOptions,
  ): Promise<SignalsmithStretchNode>
}
