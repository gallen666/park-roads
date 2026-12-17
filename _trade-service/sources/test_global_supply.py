import unittest
from datetime import datetime, timezone

from global_supply import (
    BAGS, COCONUT, COFFEE, SOLAR, TEA, bag_item, bags_index, coconut_item,
    coconut_index, coffee_index, coffee_item, collect_supply, solar_item,
)

STAMP = datetime(2026, 12, 17, tzinfo=timezone.utc)
COFFEE_PATH = '/en/produtos_igc/freeze-dried-instant-coffee-bulk/'
COFFEE_ITEM = 'https://iguacu.com.br'+COFFEE_PATH
BAG_ITEM = 'https://www.detpak.com/bags/medium-paper-twist-handle-bag/c374s0010a/'
FIRM = 'https://www.srilankabusiness.com/exporters-directory/company-profiles/hero-nature-products-pvt-ltd/'
TEA_BODY = '<main><h2 id="bulk">Bulk Products</h2><h3>Rooibos &amp; Green Rooibos</h3><h3>Honeybush &amp; Green Honeybush</h3></main>'


class TestCatalogue(unittest.TestCase):
    def test_manufacturer_catalogue_ordinal_is_not_an_offer(self):
        pages = {
            COFFEE:f'<h4>Bulk</h4><a href="{COFFEE_ITEM}">Freeze Dried Instant Coffee</a>',
            COFFEE_ITEM:f'<link rel="canonical" href="{COFFEE_ITEM}"/><div><h1>Freeze Dried Instant Coffee</h1> Category: Bulk</div><h5>Freeze Dried Instant Coffee</h5>',
            TEA:TEA_BODY,
        }
        def get(url):
            if url not in pages:
                raise OSError('unavailable')
            return pages[url]
        rows,sources = collect_supply(STAMP,get)
        self.assertEqual(len(rows),2)
        self.assertEqual({row['evidenceType'] for row in rows},{'manufacturer_catalogue'})
        self.assertEqual(len({r['id'] for r in rows}),2)
        for row in rows:
            self.assertNotIn('deadline',row)
            self.assertNotIn('published',row)
            self.assertNotIn('price',row)
            self.assertEqual(row['verifiedAt'],'2026-12-17T00:00:00Z')
        self.assertIn('冻干咖啡',next(r for r in rows if r['country']=='Brazil')['keywords'])
        self.assertEqual([s['status'] for s in sources if s['source']=='Detpak carry bags'],['error'])

    def test_catalogues_only_follow_expected_official_product_urls(self):
        listing=f'<h4>Bulk</h4><a href="{COFFEE_PATH}">Freeze Dried Instant Coffee</a>'
        listing+=f'<a href="https://not-the-producer.example{COFFEE_PATH}">Freeze Dried Instant Coffee</a>'
        self.assertEqual(coffee_index(listing),[(COFFEE_ITEM,'Freeze Dried Instant Coffee')])
        with self.assertRaises(ValueError):
            coffee_item('<h1>New product</h1><h5>Other coffee</h5>', COFFEE_ITEM,'Freeze Dried Instant Coffee')
        self.assertEqual(bags_index(f'<h1>Carry bags</h1><a href="{BAG_ITEM}">Paper Bag</a>'),[(BAG_ITEM,'Paper Bag')])

    def test_item_code_and_actual_pack_dimensions(self):
        def dl(key,val):
            return f'<dl class="data-item"><dt>{key}</dt><dd>{val}</dd></dl>'
        body='<h1>MEDIUM PAPER BAG</h1>'+''.join(dl(k,v) for k,v in {
            'Item Code':'C374S0010A','Category':'CARRY BAGS','Raw Materials':'Paper',
            'Size (L x W x G) (mm)':'420 x 320 x 110','Carton':'250',
        }.items())
        result=bag_item(body,BAG_ITEM,'medium paper bag')
        self.assertEqual(result['reference'],'C374S0010A')
        self.assertIn('420 x 320 x 110',result['description'])
        self.assertIn('250',result['description'])
        with self.assertRaises(ValueError):
            bag_item(body.replace('C374S0010A','NEW-CODE'),BAG_ITEM,'medium paper bag')

    def test_edb_requires_product_in_profile_and_index(self):
        listing=f'<h1>Coconut Milk Powder</h1><div><h4>HERO</h4><p>Coconut milk powder</p><a href="{FIRM}">View</a></div>'
        self.assertEqual(coconut_index(listing),[(FIRM,'HERO')])
        self.assertEqual(coconut_index(listing.replace('Coconut milk powder</p>','Coconut milk</p>')),[])
        detail='<h1>HERO</h1><p><span class="text-label">Products / Services Range</span>Coconut Milk Powder</p>'
        self.assertIn('椰奶粉',coconut_item(detail,FIRM,'HERO')['keywords'])
        with self.assertRaises(ValueError):
            coconut_item(detail.replace('Coconut Milk Powder','Coconut Milk'),FIRM,'HERO')

    def test_solar_model_and_shipping_origin(self):
        body=f'<link rel="canonical" href="{SOLAR}"/><h1>SunLight</h1><p>Solar charge controller for lighting.</p><p>Newtown, PA 18940 USA</p>'
        body+='<table><tr><th>Model</th><th>SL-10L-12V</th></tr><tr><th>Charge Rating</th><td>10 amps</td></tr><tr><th>Nominal Battery Voltage</th><td>12V</td></tr></table>'
        result=solar_item(body)
        self.assertIn('10 A',result['description'])
        self.assertIn('美国为品牌主体所在地',result['description'])
        self.assertIn('太阳能照明控制器',result['keywords'])
        with self.assertRaises(ValueError):
            solar_item(body.replace('SL-10L-12V','ANOTHER'))


if __name__ == '__main__':
    unittest.main()
