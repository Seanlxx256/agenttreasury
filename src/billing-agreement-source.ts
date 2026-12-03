import {createHash} from 'node:crypto';
import {PaymentError} from './payments.js';

type Span={from:number;to:number};
export type AgreementPointer={reference:string;sha256:string;encoding:'utf-8';bytes:number;base:Span;qualifications:({id:string}&Span)[]};
export type AgreementDocument=AgreementPointer&{text:string};
export type AgreementInput={reference:string;text:string;sha256?:string;baseStart?:number;qualificationStarts?:{id:string;start:number}[]};

export function bindAgreement(clause:string,qualifications:{id:string;text:string}[],source:AgreementInput):AgreementDocument {
  const raw=Buffer.from(source.text,'utf8'),sha256=createHash('sha256').update(raw).digest('hex');
  if(source.sha256&&source.sha256.toLowerCase()!==sha256)throw new PaymentError(422,'AGREEMENT_SOURCE_DIGEST_MISMATCH');
  const offsets=new Map((source.qualificationStarts??[]).map(s=>[s.id,s.start]));
  if(offsets.size!==(source.qualificationStarts?.length??0)||[...offsets.keys()].some(id=>!qualifications.some(q=>q.id===id)))throw new PaymentError(422,'UNKNOWN_AGREEMENT_CLAUSE');
  function span(quote:string,hint?:number):Span {
    const bytes=Buffer.from(quote,'utf8'),at=hint??raw.indexOf(bytes);
    if(!bytes.length||at<0||at+bytes.length>raw.length||!raw.subarray(at,at+bytes.length).equals(bytes))throw new PaymentError(422,'AGREEMENT_QUOTE_MISMATCH');
    if(hint===undefined&&raw.indexOf(bytes,at+1)!==-1)throw new PaymentError(422,'AMBIGUOUS_AGREEMENT_QUOTE');
    return {from:at,to:at+bytes.length};
  }
  return {reference:source.reference,sha256,encoding:'utf-8',bytes:raw.length,base:span(clause,source.baseStart),
    qualifications:qualifications.map(q=>({id:q.id,...span(q.text,offsets.get(q.id))})),text:source.text};
}
export function agreementPointer(source:AgreementDocument):AgreementPointer {
  const {text,...pointer}=source;return pointer;
}
