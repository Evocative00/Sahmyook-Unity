import type {Metadata} from 'next'
import Ride from './Ride';
import {siteMeta} from './share-message'
// Only the public page. The operator pages must not point here.
export const metadata:Metadata={alternates:{canonical:siteMeta.url}}
export default function Page(){
 return <Ride/>
}
