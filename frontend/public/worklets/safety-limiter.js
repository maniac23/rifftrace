/**
 * Transparent lookahead safety limiter from ADR-0012 / #77.
 *
 * The ceiling is 0.98 with a 5 ms linear-attack delay line and a 20 ms
 * exponential release. Overlapping peaks are handled by taking the minimum of
 * every scheduled attack ramp, and no sample is hard-clipped.
 */
const CEILING = 0.98
const LOOKAHEAD_MS = 5
const RELEASE_MS = 20

class RiffTraceSafetyLimiter extends AudioWorkletProcessor {
  constructor() {
    super()
    this.lookaheadSamples = Math.max(1, Math.round(sampleRate * LOOKAHEAD_MS / 1000))
    this.delayLine = new Float32Array(this.lookaheadSamples)
    this.delayIndex = 0
    this.attackSchedule = new Float32Array(this.lookaheadSamples + 1)
    this.attackSchedule.fill(1)
    this.scheduleIndex = 0
    this.releaseGain = 1
    this.releaseCoefficient = Math.exp(-1 / (sampleRate * RELEASE_MS / 1000))
  }

  process(inputs, outputs) {
    const input = inputs[0]
    const output = outputs[0]
    const inputChannel = input && input[0]
    const outputChannel = output[0]
    if (!outputChannel) return true

    const frames = outputChannel.length
    for (let frame = 0; frame < frames; frame += 1) {
      const sample = inputChannel && frame < inputChannel.length ? inputChannel[frame] : 0
      const delayed = this.delayLine[this.delayIndex]
      this.delayLine[this.delayIndex] = sample
      this.delayIndex = (this.delayIndex + 1) % this.lookaheadSamples

      const slot = this.scheduleIndex
      let attackGain = this.attackSchedule[slot]
      this.attackSchedule[slot] = 1
      this.scheduleIndex = (this.scheduleIndex + 1) % this.attackSchedule.length

      if (Math.abs(sample) > CEILING) {
        const requiredGain = CEILING / Math.abs(sample)
        const lookahead = this.lookaheadSamples
        for (let offset = 1; offset <= lookahead; offset += 1) {
          const targetSlot = (slot + offset) % this.attackSchedule.length
          const rampGain = 1 + (requiredGain - 1) * (offset / lookahead)
          if (rampGain < this.attackSchedule[targetSlot]) {
            this.attackSchedule[targetSlot] = rampGain
          }
        }
      }

      this.releaseGain = 1 - (1 - this.releaseGain) * this.releaseCoefficient
      const gain = Math.min(attackGain, this.releaseGain)
      if (attackGain < this.releaseGain) this.releaseGain = attackGain

      const limited = delayed * gain
      for (let channel = 0; channel < output.length; channel += 1) {
        output[channel][frame] = limited
      }
    }
    return true
  }
}

registerProcessor('rifftrace-safety-limiter', RiffTraceSafetyLimiter)
