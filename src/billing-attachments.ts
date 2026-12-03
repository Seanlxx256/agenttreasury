import {bindAgreement,type AgreementDocument} from './billing-agreement-source.js';
import {PaymentError} from './payments.js';

export type BillingQualification={id:string;text:string;requiredAttachment?:string};
export type AttachmentInput={reference:string;text:string;quote:string;sha256?:string;quoteStart?:number};
export type ApprovedAttachment={reference:string;quote:string;document:AgreementDocument;approvedBy:string;approvedAt:string};

export function bindAttachment(qualification:BillingQualification,input:AttachmentInput) {
  if(!qualification.requiredAttachment || qualification.requiredAttachment!==input.reference ||
    !qualification.text.includes(input.reference))throw new PaymentError(422,'ATTACHMENT_REFERENCE_MISMATCH');
  if(!input.quote.trim() || !input.text.trim() || Buffer.byteLength(input.text,'utf8')>8192)
    throw new PaymentError(422,'INVALID_ATTACHMENT_DOCUMENT');
  return bindAgreement(input.quote,[],{reference:input.reference,text:input.text,sha256:input.sha256,baseStart:input.quoteStart});
}
