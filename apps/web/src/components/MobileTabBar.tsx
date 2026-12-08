'use client';
import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useEffect,useState} from 'react';
import {TabBar} from 'antd-mobile';
import {House,Package,Scissors,Sparkles,UserRound} from 'lucide-react';

const destinations=[
 {href:'/',label:'Home',Icon:House},
 {href:'/gigs',label:'Explore',Icon:Scissors},
 {href:'/ai-studio',label:'AI Studio',Icon:Sparkles},
 {href:'/orders',label:'Orders',Icon:Package},
 {href:'/profile',label:'Account',Icon:UserRound},
] as const;

export function MobileTabBar(){
 const pathname=usePathname();
 const [mobile,setMobile]=useState(false);
 useEffect(()=>{
  const query=window.matchMedia('(max-width: 690px)');
  const sync=()=>setMobile(query.matches);
  sync();
  query.addEventListener('change',sync);
  return ()=>query.removeEventListener('change',sync);
 },[]);
 // Keep transactional forms and staff workspaces clear of customer navigation.
 if(!mobile||/^\/(book|checkout|admin|tailor|delivery|login)(\/|$)/.test(pathname))return null;
 const route=pathname==='/tailors'||pathname.startsWith('/tailors/')||pathname==='/services'?'/gigs':pathname;
 const selected=destinations.find(({href})=>route===href||(href!=='/'&&route.startsWith(href+'/')))?.href??null;
 return <nav className="mobile-app-tabbar" aria-label="StitchMate mobile tabs">
  <TabBar activeKey={selected}>
   {destinations.map(({href,label,Icon})=><TabBar.Item key={href} title={
    <Link href={href} className="mobile-app-tab-link" aria-current={selected===href?'page':undefined}>
     <Icon size={21} aria-hidden="true"/><span>{label}</span>
    </Link>
   }/>)}
  </TabBar>
 </nav>;
}
