// A guest button and a customer-written message both advance last_guest. Match
// the persisted event written in the same transaction, never a phrase in user text.
export function mailActivity(s,ref){
 const t=s.get(`SELECT c.last_guest,c.revision,c.topic,c.status,ti.cycle,w.ai_allowed,b.state booking
 FROM cases c JOIN ticket_info ti ON c.id=ti.case_id JOIN staff_work w ON w.case_id=c.id
 LEFT JOIN bookings b ON b.case_id=c.id WHERE c.id=?`,ref.case_id);
 if(!t||t.status==='closed'||t.cycle!==ref.cycle)return null;
 const updates=t.last_guest===ref.guest_seq?[]:s.all(`SELECT m.seq,
  EXISTS(SELECT 1 FROM attachments f WHERE f.seq=m.seq) has_file,
  CASE WHEN NOT EXISTS(SELECT 1 FROM messages x WHERE x.case_id=m.case_id AND x.speaker='guest' AND x.seq<>m.seq AND x.at=m.at)
   THEN (SELECT CASE WHEN count(*)=1 THEN min(e.event) END FROM milestones e
     WHERE e.case_id=m.case_id AND e.speaker='guest' AND e.at=m.at) END event
  FROM messages m WHERE m.case_id=? AND m.seq>? AND m.speaker='guest' ORDER BY m.seq DESC LIMIT 16`,ref.case_id,ref.guest_seq);
 const needsAudit=t.last_guest!==ref.guest_seq&&(!updates.length||updates.length>=16||updates.some(v=>v.has_file||!['acceptTime','shareUU'].includes(v.event)));
 return {t,updates,needsAudit}
}
export function isRepeat(s,ref,text,after){
 if(!text)return false;
 const comparison=str=>str.normalize('NFKC').replace(/[\s\u200b-\u200f\ufeff]/g,'');
 const clean=comparison(text);
 const messages=s.all("SELECT private_text FROM messages WHERE case_id=? AND speaker='staff' AND seq>? ORDER BY seq DESC LIMIT 48",ref.case_id,after??ref.guest_seq);
 return messages.some(row=>comparison(s.decrypt('message/'+ref.case_id+'/staff',row.private_text))===clean)
}
