import json
import unittest
from datetime import datetime, timezone

import world_bank as wb

NOW=datetime(2026,12,17,6,tzinfo=timezone.utc)
ROW=dict(id='OP00487259',notice_type='Invitation for Bids',procurement_group_desc='Goods',
         market_approach_name='Open',market_approach_region_name='International',notice_status='Published',
         submission_date='2026-12-15T00:00:00Z',submission_deadline_date='2027-02-15T00:00:00Z',
         contact_ctry_name='Mozambique',contact_organization='Electricity of Mozambique',
         bid_description='Supply of Solar LED Street Lights and Arms',notice_lang_name='English')
def reply(rows):
    return json.dumps({'procnotices':rows}).encode()

class WorldBankTests(unittest.TestCase):
    def test_only_live_open_international_bids_from_borrowers(self):
        r=wb.record(ROW,NOW)
        self.assertEqual((r['party'],r['country'],r['side']),('Electricity of Mozambique','Mozambique','demand'))
        self.assertIn('太阳能路灯',r['keywords'])
        self.assertEqual(r['deadline'],'2027-02-15')
        self.assertNotIn('deadlineAt',r)
        for changed in [dict(notice_type='General Procurement Notice'),dict(notice_type='Contract Award'),
                        dict(market_approach_region_name='National'),dict(market_approach_name='Limited'),
                        dict(notice_status='Cancelled'),dict(procurement_group_desc='Works'),
                        dict(id='OP1'),dict(submission_deadline_date='2026-12-15')]:
            self.assertIsNone(wb.record(dict(ROW,**changed),NOW))

    def test_anonymous_region_does_not_become_supplier_or_buyer_country(self):
        sample=dict(ROW,project_ctry_name='East Asia and Pacific',project_ctry_code='4E',contact_ctry_name='Tonga')
        self.assertEqual(wb.record(sample,NOW)['country'],'Tonga')
        self.assertIsNone(wb.record(dict(sample,contact_ctry_name=''),NOW))
        item=wb.record(dict(ROW,bid_description='Supply of cables'),NOW)
        self.assertNotIn('reviewedTitleZh',item)
        self.assertNotIn('太阳能路灯',item['keywords'])

    def test_verified_detail_cancellation_or_changed_deadline_overrides_listing(self):
        for changes in [dict(notice_status='Cancelled'),dict(notice_status='Published',submission_deadline_date='2027-02-06')]:
            fetch=lambda url: reply([ROW] if url==wb.LIST_URL else [dict(id=ROW['id'],**changes)])
            results,states=wb.collect_world_bank(NOW,fetch)
            self.assertEqual(results,[])
            self.assertEqual(states[0]['status'],'ok')

    def test_confirmed_cutoff_applies_on_closing_day_and_earlier_list_time_is_not_reused(self):
        detail = dict(id=ROW['id'],notice_status='Published',submission_deadline_date='2027-02-15',
                      submission_deadline_time='14:00',notice_text='Maputo, Mozambique before 02:00 PM, local time on 15th February 2027. Electronic bidding will not be permitted.')
        fetch=lambda url: reply([ROW] if url==wb.LIST_URL else [detail])
        before=datetime(2027,2,15,11,59,tzinfo=timezone.utc)
        after=datetime(2027,2,15,12,tzinfo=timezone.utc)
        active,_=wb.collect_world_bank(before,fetch)
        self.assertEqual(active[0]['deadlineAt'],'2027-02-15T14:00:00+02:00')
        self.assertIn('纸质',active[0]['description'])
        self.assertFalse(wb.collect_world_bank(after,fetch)[0])

    def test_unknown_timezone_hides_early_and_source_failure_is_visible(self):
        r,s=wb.collect_world_bank(datetime(2027,2,14,11,tzinfo=timezone.utc),lambda u:reply([ROW]))
        self.assertEqual(r,[])
        self.assertEqual(s[0]['status'],'ok')
        r,s=wb.collect_world_bank(NOW,lambda u:b'upstream failure')
        self.assertEqual((r,s[0]['status']),([],'error'))

if __name__=='__main__':
    unittest.main()
