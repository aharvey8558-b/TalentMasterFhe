pragma solidity ^08.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract TalentMasterFhe is ZamaEthereumConfig {
    
    struct TalentProfile {
        string talentId;                
        euint32 encryptedScore;         
        uint256 publicDeals;            
        uint256 publicVolume;           
        string description;             
        address creator;                
        uint256 timestamp;              
        uint32 decryptedScore;          
        bool isVerified;                
    }
    
    mapping(string => TalentProfile) public talentProfiles;
    string[] public talentIds;
    
    event TalentProfileCreated(string indexed talentId, address indexed creator);
    event DecryptionVerified(string indexed talentId, uint32 decryptedScore);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createTalentProfile(
        string calldata talentId,
        string calldata name,
        externalEuint32 encryptedScore,
        bytes calldata inputProof,
        uint256 publicDeals,
        uint256 publicVolume,
        string calldata description
    ) external {
        require(bytes(talentProfiles[talentId].talentId).length == 0, "Talent profile already exists");
        require(FHE.isInitialized(FHE.fromExternal(encryptedScore, inputProof)), "Invalid encrypted input");
        
        talentProfiles[talentId] = TalentProfile({
            talentId: talentId,
            encryptedScore: FHE.fromExternal(encryptedScore, inputProof),
            publicDeals: publicDeals,
            publicVolume: publicVolume,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedScore: 0,
            isVerified: false
        });
        
        FHE.allowThis(talentProfiles[talentId].encryptedScore);
        FHE.makePubliclyDecryptable(talentProfiles[talentId].encryptedScore);
        
        talentIds.push(talentId);
        emit TalentProfileCreated(talentId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata talentId, 
        bytes memory abiEncodedClearScore,
        bytes memory decryptionProof
    ) external {
        require(bytes(talentProfiles[talentId].talentId).length > 0, "Talent profile does not exist");
        require(!talentProfiles[talentId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(talentProfiles[talentId].encryptedScore);
        
        FHE.checkSignatures(cts, abiEncodedClearScore, decryptionProof);
        
        uint32 decodedScore = abi.decode(abiEncodedClearScore, (uint32));
        
        talentProfiles[talentId].decryptedScore = decodedScore;
        talentProfiles[talentId].isVerified = true;
        
        emit DecryptionVerified(talentId, decodedScore);
    }
    
    function getEncryptedScore(string calldata talentId) external view returns (euint32) {
        require(bytes(talentProfiles[talentId].talentId).length > 0, "Talent profile does not exist");
        return talentProfiles[talentId].encryptedScore;
    }
    
    function getTalentProfile(string calldata talentId) external view returns (
        string memory name,
        uint256 publicDeals,
        uint256 publicVolume,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedScore
    ) {
        require(bytes(talentProfiles[talentId].talentId).length > 0, "Talent profile does not exist");
        TalentProfile storage profile = talentProfiles[talentId];
        
        return (
            profile.talentId,
            profile.publicDeals,
            profile.publicVolume,
            profile.description,
            profile.creator,
            profile.timestamp,
            profile.isVerified,
            profile.decryptedScore
        );
    }
    
    function getAllTalentIds() external view returns (string[] memory) {
        return talentIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}