import { z } from 'zod'

export const tuningStringSchema = z.strictObject({
  string: z.number().int().min(1).max(6),
  openPitch: z.number().int().min(0).max(127),
})

export const tuningSchema = z
  .strictObject({
    id: z.string().min(1).max(80),
    name: z.string().min(1).max(80),
    strings: z.array(tuningStringSchema).length(6),
  })
  .superRefine((tuning, context) => {
    const order = tuning.strings.map((entry) => entry.string).join(',')
    if (order !== '6,5,4,3,2,1') {
      context.addIssue({
        code: 'custom',
        message: 'Tuning strings must contain each string 1-6 once, ordered 6 to 1.',
        path: ['strings'],
      })
    }
  })

export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: z.string().min(1),
    message: z.string(),
    details: z.array(z.string()).optional(),
  }),
})

export type TuningString = z.infer<typeof tuningStringSchema>
export type Tuning = z.infer<typeof tuningSchema>
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>
