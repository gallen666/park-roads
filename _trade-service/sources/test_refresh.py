import csv
import io
import unittest
from datetime import datetime, timezone

import refresh

NOW = datetime(2026,12,17,3,0,tzinfo=timezone.utc)
REF = 'BOUA20261216063'
URL = refresh.EEN+'/verified-supplier'


def detail(partnership='Supplier agreement', end='17 December 2027', ref=REF):
    params = {'POD Reference':ref, 'Profile Type':'Business Offer',
              'Term of Validity':'17 December 2026 - '+end, "Company's Country":'Ukraine',
              'Type of partnership':'<ul><li>'+partnership+'</li></ul>',
              'Targeted Countries':'<ul><li>Romania</li><li>Poland</li></ul>',
              'Short Summary':'An enterprise offers precision machining to industrial manufacturers.'}
    return '<h1>Manufacturer offers CNC machining</h1><dl>'+''.join(
        '<dt>'+k+'</dt><dd>'+v+'</dd>' for k,v in params.items())+'</dl>'


class SourceTest(unittest.TestCase):
    def test_profile_direction_reference_targets_and_checked_translation(self):
        item = refresh.parse_profile(detail(),REF,URL,'supply',NOW)
        self.assertEqual(item['side'],'supply')
        self.assertEqual(item['targetCountries'],['Romania','Poland'])
        self.assertIn('精密机加工件',item['keywords'])
        self.assertEqual(item['published'],'2026-12-17')
        with self.assertRaises(ValueError):
            refresh.parse_profile(detail(),REF,URL,'demand',NOW)

    def test_reviewed_title_requires_exact_original(self):
        self.assertNotIn('reviewedTitleZh',refresh.parse_profile(detail(),REF,URL,'supply',NOW))
        title,zh=refresh.REVIEWED_TITLES[REF]
        original=detail().replace('Manufacturer offers CNC machining',title)
        self.assertEqual(refresh.parse_profile(original,REF,URL,'supply',NOW)['reviewedTitleZh'],zh)

    def test_market_validity_and_commercial_role(self):
        self.assertIsNone(refresh.parse_profile(detail(end='16 December 2026'),REF,URL,'supply',NOW))
        self.assertIsNone(refresh.parse_profile(detail('Investment agreement'),REF,URL,'supply',NOW))
        with self.assertRaises(ValueError):
            refresh.parse_profile(detail(),REF,refresh.EEN+'/?test=1','supply',NOW)

    def test_explicit_european_partner_clause_and_equity_only_title(self):
        europe=detail().replace('offers CNC machining</h1>','offers CNC machining to European companies</h1>')
        self.assertEqual(refresh.parse_profile(europe,REF,URL,'supply',NOW)['targetRegion'],'Europe')
        equity=detail().replace('offers CNC machining</h1>','offers a joint venture to European companies</h1>')
        self.assertIsNone(refresh.parse_profile(equity,REF,URL,'supply',NOW))

    def test_discovery_rejects_offsite_changed_filter_and_empty_lists(self):
        markup = '<div class="ecl-card__body"><i class="ecl-content-block__primary-meta-item">Business Offer</i><i class="ecl-content-block__primary-meta-item">'+REF+'</i><div class="ecl-content-block__title"><a href="'+URL+'">Details</a></div></div>'
        self.assertEqual(refresh.list_profiles(markup,'supply'),{REF:URL})
        for invalid in (markup.replace(URL,'https://other.example/profile'),'<p>none</p>'):
            with self.assertRaises(ValueError):
                refresh.list_profiles(invalid,'supply')
        with self.assertRaises(ValueError):
            refresh.list_profiles(markup,'demand')

    def test_hong_kong_exact_deadline_generation_status(self):
        body = '''<TenderNoticeList><GenerationDate>2026-12-17 00:01:00</GenerationDate><TenderNoticeRecord><Status>I</Status>
          <TenderNo>1/26</TenderNo><SubjectEnglish>Water meters</SubjectEnglish><SubjectChinese>水錶</SubjectChinese>
          <ClosingDateTime>2026-12-17 12:00:00</ClosingDateTime><IssueDateTime>2026-11-01 00:00:00</IssueDateTime>
          <Link>https://pcms2.gld.gov.hk/iprod/#/STA00303?tenderReferenceNumber=1/26</Link></TenderNoticeRecord></TenderNoticeList>'''
        self.assertEqual(len(refresh.hk_records(body,NOW)),1)
        self.assertEqual(refresh.hk_records(body,NOW.replace(hour=4)),[])
        self.assertEqual(refresh.hk_records(body.replace('<Status>I','<Status>C'),NOW),[])
        with self.assertRaises(ValueError):
            refresh.hk_records(body.replace('2026-12-17 00:01','2026-12-11 00:01'),NOW)

    def test_canada_forward_open_goods_and_scoped_fields(self):
        event={'title-titre-eng':'Office seating','tenderStatus-appelOffresStatut-eng':'Open',
               'referenceNumber-numeroReference':'cb-123-4567','noticeType-avisType-eng':'Request for Proposal',
               'procurementMethod-methodeApprovisionnement-eng':'Competitive - Open bidding',
               'procurementCategory-categorieApprovisionnement':'*GD','publicationDate-datePublication':'2026-12-15',
               'tenderClosingDate-appelOffresDateCloture':'2027-02-01T14:00:00',
               'contractingEntityName-nomEntitContractante-eng':'Public Buyer',
               'amendmentDate-dateModification':'','amendmentNumber-numeroModification':'000',
               'contactInfoEmail-informationsContactCourriel':'private@example.invalid'}
        buf=io.StringIO()
        writer=csv.DictWriter(buf,fieldnames=event)
        writer.writeheader()
        writer.writerow(event)
        writer.writerow(dict(event, **{'noticeType-avisType-eng':'Advance Contract Award Notice'}))
        writer.writerow(dict(event, **{'referenceNumber-numeroReference':'cb-1-1',
                                       'tenderClosingDate-appelOffresDateCloture':'2026-12-17T19:00:00'}))
        result=refresh.canada_records(buf.getvalue().encode(),NOW)
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]['keywords'],['办公座椅'])
        self.assertNotIn('private@example.invalid',str(result))

if __name__=='__main__':
    unittest.main()
