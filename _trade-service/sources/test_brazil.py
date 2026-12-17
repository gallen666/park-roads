import unittest
from datetime import datetime, timezone
from brazil import opportunity

NOW = datetime(2027,2,3,15,tzinfo=timezone.utc)
ROW = dict(orgaoEntidade=dict(cnpj='06554299000102',razaoSocial='Município de teste'),
           anoCompra=2027,sequencialCompra=29,numeroControlePNCP='06554299000102-1-000029/2027',
           dataAberturaProposta='2027-02-01T09:00:00',dataEncerramentoProposta='2027-02-10T10:00:00',
           dataPublicacaoPncp='2027-02-01T07:00:00',situacaoCompraId=1,modalidadeId=6,srp=True)
LINE = dict(numeroItem=4,materialOuServico='M',situacaoCompraItem=1,temResultado=False,
            tipoBeneficio=4,exigenciaConteudoNacional=False,descricao='Pneu industrial')

class BrazilTests(unittest.TestCase):
    def test_active_goods_match_canonical_identifier_and_original_language(self):
        r=opportunity(ROW,[LINE],NOW)
        self.assertEqual(r['url'],'https://pncp.gov.br/app/editais/06554299000102/2027/29')
        self.assertEqual(r['keywords'],['轮胎'])
        self.assertEqual(r['titleLanguage'],'pt')
        self.assertIn('价格登记',r['description'])
        self.assertEqual(r['displayUntil'],'2027-02-10T12:00:00+00:00')
    def test_exclude_closed_or_reserved_lines(self):
        for update in [dict(materialOuServico='S'),dict(temResultado=True),dict(tipoBeneficio=1),
                       dict(exigenciaConteudoNacional=True),dict(situacaoCompraItem=3)]:
            self.assertIsNone(opportunity(ROW,[dict(LINE,**update)],NOW))
        for update in [dict(situacaoCompraId=4),dict(dataAberturaProposta='2027-03-03T00:00:00'),
                       dict(dataEncerramentoProposta='2027-01-01T00:00:00'),dict(sequencialCompra=7)]:
            self.assertIsNone(opportunity(dict(ROW,**update),[LINE],NOW))
