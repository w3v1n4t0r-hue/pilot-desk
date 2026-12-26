from pathlib import Path
import argparse
import json
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

KEY='c731d63e44f2d52fcd122041601cfb22'
HOST='www.pilot-desk.com'
BASE=f'https://{HOST}'
INDEX=BASE+'/sitemap-index.xml'
NS={'sm':'http://www.sitemaps.org/schemas/sitemap/0.9'}

def canonical(url):
    try:
        p=urlparse(url)
    except ValueError:
        return False
    return p.scheme=='https' and p.netloc==HOST and not p.fragment

def parse_xml(data):
    root=ET.fromstring(data)
    kind=root.tag.rsplit('}',1)[-1]
    if kind=='urlset':
        return 'urls',[n.text.strip() for n in root.findall('sm:url/sm:loc',NS) if n.text and n.text.strip()]
    if kind=='sitemapindex':
        return 'sitemaps',[n.text.strip() for n in root.findall('sm:sitemap/sm:loc',NS) if n.text and n.text.strip()]
    return 'unknown',[]

def fetch(url):
    req=urllib.request.Request(url,headers={'User-Agent':'PilotDesk-IndexNow/1.0'})
    with urllib.request.urlopen(req,timeout=20) as r:
        return r.read()

def from_repo():
    sitemaps=sorted(Path('.').glob('sitemap*.xml'))
    urls=[]
    for sitemap in sitemaps:
        try:
            kind,locs=parse_xml(sitemap.read_bytes())
        except ET.ParseError as exc:
            raise SystemExit(f'Invalid repository sitemap XML at {sitemap}; no submission.') from exc
        if kind not in ('urls','sitemaps') or not locs or any(not canonical(u) for u in locs):
            raise SystemExit(f'Unexpected sitemap content at {sitemap}; no submission.')
        if kind=='urls':
            urls.extend(locs)
    if not urls:
        raise SystemExit('No canonical repository URLs; no submission.')
    return list(dict.fromkeys(urls)),len(sitemaps)

def required_fetch(url):
    try:
        return fetch(url)
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            raise SystemExit(f'IndexNow preparation rate-limited at {url}; stopping without submission.') from exc
        raise SystemExit(f'IndexNow source unavailable at {url}: HTTP {exc.code}; no submission.') from exc
    except Exception as exc:
        raise SystemExit(f'IndexNow source unavailable at {url}: {exc}; no submission.') from exc


def from_live():
    # Read the advertised index first. A partial sweep must not be submitted
    # and cached as though the entire searchable-content version was covered.
    robots=required_fetch(BASE+'/robots.txt').decode('utf-8',errors='replace')
    advertised=[]
    for line in robots.splitlines():
        name,sep,value=line.split('#',1)[0].partition(':')
        if sep and name.strip().lower()=='sitemap':
            advertised.append(value.strip())
    if INDEX not in advertised:
        raise SystemExit('Production robots.txt does not advertise the expected sitemap index; no submission.')
    candidates=[INDEX,*advertised]
    queue=list(dict.fromkeys(candidates))
    seen=set()
    urls=[]
    fetched=0
    while queue:
        sitemap_url=queue.pop(0)
        if sitemap_url in seen:
            continue
        if not canonical(sitemap_url):
            raise SystemExit(f'Unexpected sitemap URL {sitemap_url}; no submission.')
        if len(seen)>=50:
            raise SystemExit('Sitemap discovery exceeded its 50-file limit; no partial submission.')
        seen.add(sitemap_url)
        data=required_fetch(sitemap_url)
        try:
            kind,locs=parse_xml(data)
        except ET.ParseError as exc:
            raise SystemExit(f'Invalid sitemap XML at {sitemap_url}; no submission.') from exc
        if kind not in ('urls','sitemaps') or not locs:
            raise SystemExit(f'Unexpected or empty sitemap at {sitemap_url}; no submission.')
        if any(not canonical(url) for url in locs):
            raise SystemExit(f'Noncanonical location in {sitemap_url}; no submission.')
        fetched+=1
        if kind=='urls':
            urls.extend(locs)
        else:
            queue.extend(locs)

    urls=list(dict.fromkeys(urls))
    if not urls:
        raise SystemExit('No live canonical URLs could be read from production sitemaps.')
    return urls,fetched

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--live',action='store_true')
    args=parser.parse_args()

    urls,source_count=from_live() if args.live else from_repo()
    payload={'host':HOST,'key':KEY,'keyLocation':f'{BASE}/{KEY}.txt','urlList':urls}
    Path('indexnow-payload.json').write_text(json.dumps(payload,separators=(',',':')))
    source='live production' if args.live else 'repository'
    print(f'Prepared {len(urls)} canonical URLs from {source_count} {source} sitemap file(s) for IndexNow')


if __name__=='__main__':
    main()
